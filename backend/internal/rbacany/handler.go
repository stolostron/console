// Copyright Contributors to the Open Cluster Management project

package rbacany

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	authzv1 "k8s.io/api/authorization/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"

	"github.com/stolostron/console/backend/internal/auth"
	"github.com/stolostron/console/backend/internal/httpx"
)

const (
	// Route is the endpoint used for any-namespace authorization checks.
	Route = "/rbac/any-namespace"

	maxRequestBytes = 1 << 20
	reviewBatchSize = 40

	// clientCacheTTL bounds how long a cached per-token client is reused before
	// it is discarded and recreated on the next request.
	clientCacheTTL = 10 * time.Minute
	// maxCachedClients caps the number of per-token clients retained at once so
	// the cache cannot grow without bound as distinct tokens are seen.
	maxCachedClients = 1024
)

// Request contains the resource attributes and visible namespaces to check.
type Request struct {
	ResourceAttributes authzv1.ResourceAttributes `json:"resourceAttributes"`
	Namespaces         []string                   `json:"namespaces"`
}

// Response reports whether the caller can perform the action in at least one namespace.
type Response struct {
	Allowed bool `json:"allowed"`
}

// Options configures the any-namespace RBAC endpoint.
type Options struct {
	RESTConfig    *rest.Config
	ClientForUser func(userToken string) (kubernetes.Interface, error)
}

type cachedClient struct {
	client  kubernetes.Interface
	expires time.Time
}

// Handler serves the any-namespace RBAC endpoint.
type Handler struct {
	clientForUser func(userToken string) (kubernetes.Interface, error)
	now           func() time.Time
	clientsMu     sync.Mutex
	clients       map[string]cachedClient
}

// New builds the endpoint handler. The Kubernetes client uses the request user's token.
func New(opts Options) *Handler {
	newClient := opts.ClientForUser
	if newClient == nil {
		newClient = func(userToken string) (kubernetes.Interface, error) {
			if opts.RESTConfig == nil {
				return nil, errors.New("rest config is required")
			}
			cfg := auth.UserRESTConfig(opts.RESTConfig, userToken)
			if cfg.RateLimiter == nil && cfg.QPS == 0 && cfg.Burst == 0 {
				cfg.QPS = 50
				cfg.Burst = 100
			}
			return kubernetes.NewForConfig(cfg)
		}
	}
	return &Handler{
		clientForUser: newClient,
		now:           time.Now,
		clients:       make(map[string]cachedClient),
	}
}

// ServeHTTP evaluates the permission check as the user who made the request.
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	userToken, ok := auth.RequireToken(w, r)
	if !ok {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBytes)
	var request Request
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(&request); err != nil {
		http.Error(w, "invalid any-namespace RBAC request", http.StatusBadRequest)
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		http.Error(w, "invalid any-namespace RBAC request", http.StatusBadRequest)
		return
	}
	if request.ResourceAttributes.Verb == "" || request.ResourceAttributes.Resource == "" {
		http.Error(w, "resourceAttributes must include verb and resource", http.StatusBadRequest)
		return
	}
	namespaces, err := uniqueNamespaces(request.Namespaces)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	client, err := h.clientForToken(userToken)
	if err != nil {
		http.Error(w, "unable to create user authorization client", http.StatusServiceUnavailable)
		return
	}
	allowed, err := anyNamespaceAuthorized(r.Context(), client, request.ResourceAttributes, namespaces)
	if err != nil {
		if apierrors.IsUnauthorized(err) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		http.Error(w, "unable to complete authorization review", http.StatusServiceUnavailable)
		return
	}

	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	_ = json.NewEncoder(w).Encode(Response{Allowed: allowed})
}

// clientForToken returns a Kubernetes client bound to the given user token,
// reusing a cached client when possible to avoid rebuilding one per request.
//
// Because the cache is keyed by raw user token, a steady stream of distinct
// tokens (token rotation, many users, expired/invalid tokens) would otherwise
// let the map grow without bound and leak memory. Two independent limits keep
// it bounded:
//
//   - TTL: entries older than clientCacheTTL are treated as a miss and lazily
//     recreated. Expiry is checked on access rather than by a background
//     goroutine, since the handler has no shutdown hook to stop one.
//   - Size cap: at most maxCachedClients entries are retained. This bounds the
//     worst case where many unique tokens arrive faster than the TTL can expire
//     them, which the TTL alone cannot prevent.
//
// On a miss for a new token, expired entries are swept first; if the cache is
// still full, one arbitrary entry is evicted to make room. Evicting a live
// client is cheap because it is simply rebuilt on its next request.
func (h *Handler) clientForToken(userToken string) (kubernetes.Interface, error) {
	h.clientsMu.Lock()
	defer h.clientsMu.Unlock()

	now := h.now()
	if entry, ok := h.clients[userToken]; ok && now.Before(entry.expires) {
		return entry.client, nil
	}

	client, err := h.clientForUser(userToken)
	if err != nil {
		return nil, err
	}

	h.evictExpiredLocked(now)
	// Only evict to enforce the cap when inserting a genuinely new key; refreshing
	// an existing token reuses its slot and must not evict another entry.
	if len(h.clients) >= maxCachedClients {
		if _, ok := h.clients[userToken]; !ok {
			h.evictOneLocked()
		}
	}
	h.clients[userToken] = cachedClient{client: client, expires: now.Add(clientCacheTTL)}
	return client, nil
}

// evictExpiredLocked drops cache entries past their TTL. Callers must hold clientsMu.
func (h *Handler) evictExpiredLocked(now time.Time) {
	for token, entry := range h.clients {
		if !now.Before(entry.expires) {
			delete(h.clients, token)
		}
	}
}

// evictOneLocked removes a single entry to make room when the cache is full.
// Callers must hold clientsMu.
func (h *Handler) evictOneLocked() {
	for token := range h.clients {
		delete(h.clients, token)
		return
	}
}

func uniqueNamespaces(namespaces []string) ([]string, error) {
	seen := make(map[string]struct{}, len(namespaces))
	result := make([]string, 0, len(namespaces))
	for _, namespace := range namespaces {
		namespace = strings.TrimSpace(namespace)
		if namespace == "" {
			return nil, errors.New("namespaces must contain non-empty names")
		}
		if _, exists := seen[namespace]; exists {
			continue
		}
		seen[namespace] = struct{}{}
		result = append(result, namespace)
	}
	return result, nil
}

func anyNamespaceAuthorized(
	ctx context.Context,
	client kubernetes.Interface,
	resourceAttributes authzv1.ResourceAttributes,
	namespaces []string,
) (bool, error) {
	if len(namespaces) == 0 {
		return false, nil
	}

	admin, err := checkAdminAccess(ctx, client)
	if err != nil {
		return false, err
	}
	if admin {
		return true, nil
	}

	var reviewFailed bool
	for start := 0; start < len(namespaces); start += reviewBatchSize {
		stop := start + reviewBatchSize
		if stop > len(namespaces) {
			stop = len(namespaces)
		}
		batch := namespaces[start:stop]
		batchContext, cancel := context.WithCancel(ctx)
		results := make(chan reviewResult, len(batch))
		for _, namespace := range batch {
			attributes := resourceAttributes
			attributes.Namespace = namespace
			go func(attributes authzv1.ResourceAttributes) {
				status, reviewErr := review(batchContext, client, attributes)
				results <- reviewResult{status: status, err: reviewErr}
			}(attributes)
		}

		for range batch {
			select {
			case <-ctx.Done():
				cancel()
				return false, ctx.Err()
			case result := <-results:
				if result.err == nil && result.status.Allowed {
					cancel()
					return true, nil
				}
				if result.err != nil || result.status.EvaluationError != "" {
					reviewFailed = true
				}
			}
		}
		cancel()
	}

	if reviewFailed {
		return false, errors.New("one or more namespace reviews failed")
	}
	return false, nil
}

type reviewResult struct {
	status authzv1.SubjectAccessReviewStatus
	err    error
}

func checkAdminAccess(ctx context.Context, client kubernetes.Interface) (bool, error) {
	status, err := review(ctx, client, authzv1.ResourceAttributes{
		Name:      "*",
		Namespace: "*",
		Resource:  "*",
		Verb:      "*",
	})
	if err != nil {
		return false, err
	}
	if status.Allowed {
		return true, nil
	}
	if status.EvaluationError != "" {
		return false, errors.New("admin authorization review failed")
	}
	return false, nil
}

func review(
	ctx context.Context,
	client kubernetes.Interface,
	resourceAttributes authzv1.ResourceAttributes,
) (authzv1.SubjectAccessReviewStatus, error) {
	result, err := client.AuthorizationV1().SelfSubjectAccessReviews().Create(ctx, &authzv1.SelfSubjectAccessReview{
		Spec: authzv1.SelfSubjectAccessReviewSpec{ResourceAttributes: &resourceAttributes},
	}, metav1.CreateOptions{})
	if err != nil {
		return authzv1.SubjectAccessReviewStatus{}, err
	}
	return result.Status, nil
}
