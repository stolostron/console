// Copyright Contributors to the Open Cluster Management project

package oauth_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stolostron/console/backend/internal/auth"
	"github.com/stolostron/console/backend/internal/httpx"
	"github.com/stolostron/console/backend/internal/oauth"
)

func TestLogin_StateCookie(t *testing.T) {
	for _, tc := range []struct {
		name       string
		loginURL   string
		production bool
		secure     bool
	}{
		{name: "development HTTP", loginURL: "http://console.example/login"},
		{name: "development HTTPS", loginURL: "https://console.example/multicloud/login", secure: true},
		{name: "production", loginURL: "http://console.example/login", production: true, secure: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := oauth.New(oauth.Options{
				Production: tc.production,
				Discover: func(context.Context) (oauth.Info, error) {
					return oauth.Info{AuthorizationEndpoint: "https://idp.example/authorize"}, nil
				},
			})
			previousState := ""
			for range 2 {
				started := time.Now()
				rec := httptest.NewRecorder()
				h.Login(rec, httptest.NewRequest(http.MethodGet, tc.loginURL, nil))
				if rec.Code != http.StatusFound {
					t.Fatalf("login status %d", rec.Code)
				}
				location, err := url.Parse(rec.Header().Get("Location"))
				if err != nil {
					t.Fatal(err)
				}
				cookie := responseCookie(t, rec, "acm-oauth-state")
				if len(cookie.Value) < 26 || cookie.Value != location.Query().Get("state") || cookie.Value == previousState {
					t.Fatal("each login must generate a fresh state matching its cookie")
				}
				if !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != "/" || cookie.Domain != "" {
					t.Fatalf("state cookie attributes: %s", cookie)
				}
				if cookie.Secure != tc.secure || cookie.MaxAge != 600 {
					t.Fatalf("Secure=%t MaxAge=%d", cookie.Secure, cookie.MaxAge)
				}
				if cookie.Expires.Before(started.Add(9*time.Minute)) || cookie.Expires.After(time.Now().Add(10*time.Minute)) {
					t.Fatalf("unexpected state expiration %s", cookie.Expires)
				}
				if rec.Header().Get("Cache-Control") != "no-store" {
					t.Fatal("login response must not be cached")
				}
				previousState = cookie.Value
			}
		})
	}
}

func TestCallback_RejectsInvalidStateBeforeDiscovery(t *testing.T) {
	for _, tc := range []struct {
		name   string
		query  string
		cookie *http.Cookie
	}{
		{name: "missing query"},
		{name: "missing cookie", query: "code=test&state=pending"},
		{name: "empty cookie", query: "code=test&state=pending", cookie: &http.Cookie{Name: "acm-oauth-state"}},
		{name: "missing state", query: "code=test", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
		{name: "empty state", query: "code=test&state=", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
		{name: "both empty", query: "code=test&state=", cookie: &http.Cookie{Name: "acm-oauth-state"}},
		{name: "mismatched state", query: "code=test&state=another", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
		{name: "different length", query: "code=test&state=x", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
		{name: "duplicate state", query: "code=test&state=pending&state=pending", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
		{name: "conflicting state", query: "code=test&state=pending&state=another", cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := oauth.New(oauth.Options{
				Discover: func(context.Context) (oauth.Info, error) {
					t.Fatal("invalid state must be rejected before discovery or token exchange")
					return oauth.Info{}, nil
				},
			})
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, "/login/callback?"+tc.query, nil)
			if tc.cookie != nil {
				req.AddCookie(tc.cookie)
			}
			h.Callback(rec, req)
			if rec.Code != http.StatusBadRequest || rec.Body.String() != "Invalid OAuth state\n" {
				t.Fatalf("status %d body %q", rec.Code, rec.Body.String())
			}
			if rec.Header().Get("Location") != "" {
				t.Fatal("invalid state must not redirect")
			}
			for _, cookie := range rec.Result().Cookies() {
				if cookie.Name == auth.AccessTokenCookie {
					t.Fatal("invalid state must not set an access token")
				}
			}
			assertStateCookieCleared(t, rec)
		})
	}
}

func TestCallback_StateCookieLifecycle(t *testing.T) {
	for _, prefix := range []string{"", "/multicloud"} {
		t.Run("prefix="+prefix, func(t *testing.T) {
			var exchanges atomic.Int32
			idp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				exchanges.Add(1)
				w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
				_, _ = w.Write([]byte(`{"access_token":"test-token","token_type":"Bearer"}`))
			}))
			defer idp.Close()
			h := oauth.New(oauth.Options{
				FrontendURL: "https://console.example",
				Discover: func(context.Context) (oauth.Info, error) {
					return oauth.Info{AuthorizationEndpoint: idp.URL + "/authorize", TokenEndpoint: idp.URL + "/token"}, nil
				},
			})
			mux := http.NewServeMux()
			mux.HandleFunc(prefix+"/login", h.Login)
			mux.HandleFunc(prefix+"/login/callback", h.Callback)
			console := httptest.NewTLSServer(mux)
			defer console.Close()
			jar, err := cookiejar.New(nil)
			if err != nil {
				t.Fatal(err)
			}
			client := console.Client()
			client.Jar = jar
			client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

			for _, scenario := range []string{"success", "expired", "superseded"} {
				t.Run(scenario, func(t *testing.T) {
					login, getErr := client.Get(console.URL + prefix + "/login")
					if getErr != nil {
						t.Fatal(getErr)
					}
					login.Body.Close()
					if login.StatusCode != http.StatusFound {
						t.Fatalf("login status %d", login.StatusCode)
					}
					location, parseErr := login.Location()
					if parseErr != nil {
						t.Fatal(parseErr)
					}
					query := url.Values{"code": {"test-code"}, "state": {location.Query().Get("state")}}
					callbackURL := console.URL + prefix + "/login/callback?" + query.Encode()
					if scenario == "expired" {
						origin, _ := url.Parse(console.URL)
						jar.SetCookies(origin, []*http.Cookie{{
							Name: "acm-oauth-state", Value: query.Get("state"), Path: "/", Expires: time.Now().Add(-time.Minute),
						}})
					}
					if scenario == "superseded" {
						newLogin, loginErr := client.Get(console.URL + prefix + "/login")
						if loginErr != nil {
							t.Fatal(loginErr)
						}
						newLogin.Body.Close()
					}
					before := exchanges.Load()
					callback, callbackErr := client.Get(callbackURL)
					if callbackErr != nil {
						t.Fatal(callbackErr)
					}
					callback.Body.Close()
					wantStatus := http.StatusBadRequest
					if scenario == "success" {
						wantStatus = http.StatusFound
						if callback.Header.Get("Location") != "https://console.example" {
							t.Fatalf("callback redirect %q", callback.Header.Get("Location"))
						}
						if exchanges.Load() != before+1 {
							t.Fatal("valid callback must exchange its code")
						}
						var accessCookie bool
						for _, cookie := range callback.Cookies() {
							if cookie.Name == auth.AccessTokenCookie && cookie.Value == "test-token" {
								accessCookie = true
								break
							}
						}
						if !accessCookie {
							t.Fatal("successful callback must also set the access cookie")
						}
					} else if exchanges.Load() != before {
						t.Fatal("expired or superseded login must not exchange a code")
					}
					if callback.StatusCode != wantStatus {
						t.Fatalf("callback status %d, want %d", callback.StatusCode, wantStatus)
					}
					origin, _ := url.Parse(console.URL)
					for _, cookie := range jar.Cookies(origin) {
						if cookie.Name == "acm-oauth-state" {
							t.Fatal("callback must consume the pending state cookie")
						}
					}
					replay, replayErr := client.Get(callbackURL)
					if replayErr != nil {
						t.Fatal(replayErr)
					}
					replay.Body.Close()
					if replay.StatusCode != http.StatusBadRequest {
						t.Fatalf("callback without the consumed cookie returned %d", replay.StatusCode)
					}
				})
			}
		})
	}
}

func TestCallback_DiscoveryErrorClearsState(t *testing.T) {
	h := oauth.New(oauth.Options{
		Discover: func(context.Context) (oauth.Info, error) {
			return oauth.Info{}, fmt.Errorf("discovery unavailable")
		},
	})
	req := httptest.NewRequest(http.MethodGet, "/login/callback?code=test&state=pending", nil)
	req.AddCookie(&http.Cookie{Name: "acm-oauth-state", Value: "pending"})
	rec := httptest.NewRecorder()
	h.Callback(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("discovery error status %d", rec.Code)
	}
	assertStateCookieCleared(t, rec)
}
