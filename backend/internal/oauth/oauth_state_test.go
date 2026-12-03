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
		{
			name: "mismatched state", query: "code=test&state=another",
			cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"},
		},
		{
			name: "different length", query: "code=test&state=x",
			cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"},
		},
		{
			name: "duplicate state", query: "code=test&state=pending&state=pending",
			cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"},
		},
		{
			name: "conflicting state", query: "code=test&state=pending&state=another",
			cookie: &http.Cookie{Name: "acm-oauth-state", Value: "pending"},
		},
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
			if rec.Header().Get("Location") != "" || rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("invalid state must not redirect or be cached")
			}
			if len(rec.Result().Cookies()) != 0 {
				t.Fatal("invalid state must not change cookies")
			}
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
					testStateCookieScenario(t, client, console.URL+prefix, &exchanges, scenario)
				})
			}
		})
	}
}

func testStateCookieScenario(
	t *testing.T,
	client *http.Client,
	baseURL string,
	exchanges *atomic.Int32,
	scenario string,
) {
	t.Helper()
	callbackURL := startStateCookieLogin(t, client, baseURL)
	origin, err := url.Parse(baseURL)
	if err != nil {
		t.Fatal(err)
	}
	latestCallbackURL := ""
	if scenario == "expired" {
		client.Jar.SetCookies(origin, []*http.Cookie{{
			Name: "acm-oauth-state", Path: "/", Expires: time.Now().Add(-time.Minute),
		}})
	}
	if scenario == "superseded" {
		latestCallbackURL = startStateCookieLogin(t, client, baseURL)
	}
	wantExchanges := exchanges.Load()
	callback := getOAuthResponse(t, client, callbackURL)
	if scenario == "success" {
		assertSuccessfulStateCallback(t, callback)
		wantExchanges++
	} else {
		assertRejectedStateCallback(t, callback)
	}
	if exchanges.Load() != wantExchanges {
		t.Fatal("only a valid callback must exchange its code")
	}
	assertRejectedStateCallback(t, getOAuthResponse(t, client, callbackURL))
	if latestCallbackURL != "" {
		// Rejecting the older login must leave the newer login able to complete.
		assertSuccessfulStateCallback(t, getOAuthResponse(t, client, latestCallbackURL))
		wantExchanges++
		assertRejectedStateCallback(t, getOAuthResponse(t, client, latestCallbackURL))
	}
	if exchanges.Load() != wantExchanges {
		t.Fatal("rejected callbacks must not exchange a code")
	}
	for _, cookie := range client.Jar.Cookies(origin) {
		if cookie.Name == "acm-oauth-state" {
			t.Fatal("a matching callback must consume the pending state cookie")
		}
	}
}

// startStateCookieLogin uses the actual redirect state and browser cookie jar for a callback.
func startStateCookieLogin(t *testing.T, client *http.Client, baseURL string) string {
	t.Helper()
	login := getOAuthResponse(t, client, baseURL+"/login")
	if login.StatusCode != http.StatusFound {
		t.Fatalf("login status %d", login.StatusCode)
	}
	location, err := login.Location()
	if err != nil {
		t.Fatal(err)
	}
	query := url.Values{"code": {"test-code"}, "state": {location.Query().Get("state")}}
	return baseURL + "/login/callback?" + query.Encode()
}

func getOAuthResponse(t *testing.T, client *http.Client, requestURL string) *http.Response {
	t.Helper()
	response, err := client.Get(requestURL)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.Header.Get("Cache-Control") != "no-store" {
		t.Fatal("OAuth responses must not be cached")
	}
	return response
}

func assertSuccessfulStateCallback(t *testing.T, response *http.Response) {
	t.Helper()
	if response.StatusCode != http.StatusFound || response.Header.Get("Location") != "https://console.example" {
		t.Fatalf("callback status %d, redirect %q", response.StatusCode, response.Header.Get("Location"))
	}
	var accessCookie, stateCookie *http.Cookie
	for _, cookie := range response.Cookies() {
		switch cookie.Name {
		case auth.AccessTokenCookie:
			accessCookie = cookie
		case "acm-oauth-state":
			stateCookie = cookie
		}
	}
	if accessCookie == nil || accessCookie.Value != "test-token" {
		t.Fatal("successful callback must set the access cookie")
	}
	if stateCookie == nil || stateCookie.Value != "" || stateCookie.MaxAge != -1 {
		t.Fatal("successful callback must expire the state cookie")
	}
}

func assertRejectedStateCallback(t *testing.T, response *http.Response) {
	t.Helper()
	if response.StatusCode != http.StatusBadRequest || response.Header.Get("Location") != "" {
		t.Fatalf("rejected callback status %d, redirect %q", response.StatusCode, response.Header.Get("Location"))
	}
	if len(response.Cookies()) != 0 {
		t.Fatal("rejected callback must not change cookies")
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
