// Copyright Contributors to the Open Cluster Management project

package clusterinfo

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/discovery"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/rest"

	"github.com/stolostron/console/backend/internal/auth"
	"github.com/stolostron/console/backend/internal/httpx"
	"github.com/stolostron/console/backend/internal/hubresources"
	"github.com/stolostron/console/backend/internal/informers"
	applog "github.com/stolostron/console/backend/internal/log"
)

var (
	managedClusterGVR = schema.GroupVersionResource{
		Group:    "cluster.open-cluster-management.io",
		Version:  "v1",
		Resource: "managedclusters",
	}
	managedClusterAddOnGVR = schema.GroupVersionResource{
		Group:    "addon.open-cluster-management.io",
		Version:  "v1alpha1",
		Resource: "managedclusteraddons",
	}
	authenticationGVR = schema.GroupVersionResource{
		Group:    "config.openshift.io",
		Version:  "v1",
		Resource: "authentications",
	}
	clusterVersionGVR = schema.GroupVersionResource{
		Group:    "config.openshift.io",
		Version:  "v1",
		Resource: "clusterversions",
	}
	crdGVR = schema.GroupVersionResource{
		Group:    "apiextensions.k8s.io",
		Version:  "v1",
		Resource: "customresourcedefinitions",
	}
)

// SupportedOperator names accepted by POST /operatorCheck.
type SupportedOperator string

const (
	// OperatorAnsible is the Ansible Automation Platform operator package name.
	OperatorAnsible SupportedOperator = "ansible-automation-platform-operator"
	// OperatorGitOps is the OpenShift GitOps operator package name.
	OperatorGitOps SupportedOperator = "openshift-gitops-operator"
	// OperatorACM is the Advanced Cluster Management operator package name.
	OperatorACM SupportedOperator = "advanced-cluster-management"
	// OperatorKubeVirt is the OpenShift Virtualization (KubeVirt) operator package name.
	OperatorKubeVirt SupportedOperator = "kubevirt-hyperconverged"
)

const (
	globalHubCRDCacheTTL = 30 * time.Second
	hubFlagsCacheTTL     = 10 * time.Second
)

// Options configure cluster-info route handlers.
type Options struct {
	RESTConfig *rest.Config
	Dynamic    dynamic.Interface
	Discovery  discovery.DiscoveryInterface
	Cache      *informers.InformerCache
}

// hubFlags is the GET /hub payload plus ok, which is false when a live fetch
// failed so callers can avoid caching a partial result.
type hubFlags struct {
	isGlobalHub              bool
	localHubName             string
	isHubSelfManaged         bool
	isObservabilityInstalled bool
	authentication           map[string]interface{}
	ok                       bool
}

// Handler serves hub, cluster-version, hypershift-status, MCH/MCE components, operatorCheck, and apiPaths.
type Handler struct {
	base      *rest.Config
	dynamic   dynamic.Interface
	discovery discovery.DiscoveryInterface
	cache     *informers.InformerCache

	globalHubMu    sync.Mutex
	globalHubUntil time.Time
	globalHubValue bool

	hubFlagsMu    sync.RWMutex
	hubFlagsUntil time.Time
	hubFlagsValue hubFlags
}

// New builds a cluster-info routes handler.
func New(opts Options) *Handler {
	return &Handler{
		base:      opts.RESTConfig,
		dynamic:   opts.Dynamic,
		discovery: opts.Discovery,
		cache:     opts.Cache,
	}
}

// ServeHTTP dispatches cluster-info routes (/hub, /cluster-version, hypershift,
// MCH/MCE components, /operatorCheck, /apiPaths).
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	switch {
	case path == "/hub" && r.Method == http.MethodGet:
		h.hub(w, r)
	case path == "/cluster-version" && r.Method == http.MethodGet:
		h.clusterVersion(w, r)
	case path == "/hypershift-status" && r.Method == http.MethodGet:
		h.hypershiftStatus(w, r)
	case path == "/multiclusterhub/components" && r.Method == http.MethodGet:
		h.mchComponents(w, r)
	case path == "/multiclusterengine/components" && r.Method == http.MethodGet:
		h.mceComponents(w, r)
	case path == "/operatorCheck" && r.Method == http.MethodPost:
		h.operatorCheck(w, r)
	case path == "/apiPaths" && r.Method == http.MethodGet:
		h.apiPaths(w, r)
	default:
		http.NotFound(w, r)
	}
}

// hub serves GET /hub with global-hub, local-cluster, observability, and auth flags.
func (h *Handler) hub(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	flags := h.hubFlags(r.Context())
	resp := map[string]interface{}{
		"isGlobalHub":              flags.isGlobalHub,
		"localHubName":             flags.localHubName,
		"isHubSelfManaged":         flags.isHubSelfManaged,
		"isObservabilityInstalled": flags.isObservabilityInstalled,
		"authentication":           flags.authentication,
	}
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	_ = json.NewEncoder(w).Encode(resp)
}

// hubFlags returns cached hubFlags when fresh, otherwise loads and stores them
// for hubFlagsCacheTTL when the load succeeded (ok).
func (h *Handler) hubFlags(ctx context.Context) hubFlags {
	now := time.Now()
	h.hubFlagsMu.RLock()
	if now.Before(h.hubFlagsUntil) {
		flags := h.hubFlagsValue
		h.hubFlagsMu.RUnlock()
		return flags
	}
	h.hubFlagsMu.RUnlock()

	flags := h.loadHubFlags(ctx)
	if !flags.ok {
		return flags
	}
	h.hubFlagsMu.Lock()
	h.hubFlagsValue = flags
	h.hubFlagsUntil = now.Add(hubFlagsCacheTTL)
	h.hubFlagsMu.Unlock()
	return flags
}

// loadHubFlags prefers the informer cache, then falls back to live API reads.
func (h *Handler) loadHubFlags(ctx context.Context) hubFlags {
	if flags, ok := h.hubFlagsFromCache(ctx); ok {
		return flags
	}
	return h.hubFlagsLive(ctx)
}

// hubFlagsFromCache builds hubFlags from InformerCache when synced. The second
// return is false when the cache is unavailable or global-hub lookup cannot be trusted.
func (h *Handler) hubFlagsFromCache(ctx context.Context) (hubFlags, bool) {
	if h.cache == nil || !h.cache.HasSynced() {
		return hubFlags{}, false
	}

	localHubName := "local-cluster"
	isHubSelfManaged := false
	for _, mc := range h.cache.ListByKind("cluster.open-cluster-management.io/v1", "ManagedCluster") {
		if mc.GetLabels()["local-cluster"] == "true" {
			if name := mc.GetName(); name != "" {
				localHubName = name
			}
			isHubSelfManaged = true
			break
		}
	}

	isObservabilityInstalled := false
	for _, addon := range h.cache.ListByKind("addon.open-cluster-management.io/v1alpha1", "ManagedClusterAddOn") {
		if addon.GetNamespace() != localHubName {
			continue
		}
		name := addon.GetName()
		if name == "observability-controller" || name == "multicluster-observability-addon" {
			isObservabilityInstalled = true
			break
		}
	}

	authentication := buildAuthentication(nil)
	for _, authObj := range h.cache.ListByKind("config.openshift.io/v1", "Authentication") {
		if authObj.GetName() == "cluster" {
			authentication = buildAuthentication(authObj.Object)
			break
		}
	}

	isGlobalHub, globalOK := h.isGlobalHubCached(ctx)
	return hubFlags{
		isGlobalHub:              isGlobalHub,
		localHubName:             localHubName,
		isHubSelfManaged:         isHubSelfManaged,
		isObservabilityInstalled: isObservabilityInstalled,
		authentication:           authentication,
		ok:                       globalOK,
	}, true
}

// hubFlagsLive fetches ManagedCluster, Authentication, and global-hub CRD in
// parallel, then lists observability addons for the local hub namespace.
func (h *Handler) hubFlagsLive(ctx context.Context) hubFlags {
	var (
		isGlobalHub              bool
		globalOK                 bool
		isObservabilityInstalled bool
	)

	type mcResult struct {
		name        string
		selfManaged bool
		ok          bool
	}
	type authResult struct {
		authentication map[string]interface{}
		ok             bool
	}

	var (
		wg       sync.WaitGroup
		mcOut    mcResult
		authOut  authResult
		globalMu sync.Mutex
	)
	wg.Add(3)
	go func() {
		defer wg.Done()
		okValue, ok := h.isGlobalHubCached(ctx)
		globalMu.Lock()
		isGlobalHub, globalOK = okValue, ok
		globalMu.Unlock()
	}()
	go func() {
		defer wg.Done()
		out := mcResult{name: "local-cluster", ok: true}
		mcList, err := h.dynamic.Resource(managedClusterGVR).List(ctx, metav1.ListOptions{})
		if err != nil {
			applog.Logger().Error("list managedclusters failed", "error", err)
			out.ok = false
			mcOut = out
			return
		}
		for _, item := range mcList.Items {
			labels, _, _ := unstructured.NestedStringMap(item.Object, "metadata", "labels")
			if labels["local-cluster"] == "true" {
				name, _, _ := unstructured.NestedString(item.Object, "metadata", "name")
				if name != "" {
					out.name = name
				}
				out.selfManaged = true
				break
			}
		}
		mcOut = out
	}()
	go func() {
		defer wg.Done()
		out := authResult{authentication: buildAuthentication(nil), ok: true}
		authObj, err := h.dynamic.Resource(authenticationGVR).Get(ctx, "cluster", metav1.GetOptions{})
		if err == nil {
			out.authentication = buildAuthentication(authObj.Object)
		} else if !apierrors.IsNotFound(err) {
			applog.Logger().Error("get authentication cluster failed", "error", err)
			out.ok = false
		}
		authOut = out
	}()
	wg.Wait()

	addonOK := true
	addonList, err := h.dynamic.Resource(managedClusterAddOnGVR).Namespace(mcOut.name).List(ctx, metav1.ListOptions{})
	if err != nil {
		applog.Logger().Error("list managedclusteraddons failed", "error", err)
		addonOK = false
	} else {
		for _, item := range addonList.Items {
			name, _, _ := unstructured.NestedString(item.Object, "metadata", "name")
			if name == "observability-controller" || name == "multicluster-observability-addon" {
				isObservabilityInstalled = true
				break
			}
		}
	}

	return hubFlags{
		isGlobalHub:              isGlobalHub,
		localHubName:             mcOut.name,
		isHubSelfManaged:         mcOut.selfManaged,
		isObservabilityInstalled: isObservabilityInstalled,
		authentication:           authOut.authentication,
		ok:                       globalOK && mcOut.ok && authOut.ok && addonOK,
	}
}

// isGlobalHubCached returns whether the MulticlusterGlobalHub CRD exists and
// whether that result may be cached. NotFound is a successful negative; other
// errors return false,false so a later request can retry.
func (h *Handler) isGlobalHubCached(ctx context.Context) (bool, bool) {
	now := time.Now()
	h.globalHubMu.Lock()
	if now.Before(h.globalHubUntil) {
		value := h.globalHubValue
		h.globalHubMu.Unlock()
		return value, true
	}
	h.globalHubMu.Unlock()

	isGlobalHub := false
	crd, err := h.dynamic.Resource(crdGVR).Get(ctx,
		"multiclusterglobalhubs.operator.open-cluster-management.io", metav1.GetOptions{})
	if err == nil {
		kind, _, _ := unstructured.NestedString(crd.Object, "kind")
		if kind == "CustomResourceDefinition" {
			isGlobalHub = true
		}
	} else if apierrors.IsNotFound(err) {
		isGlobalHub = false
	} else {
		applog.Logger().Error("get global hub CRD failed", "error", err)
		return false, false
	}

	h.globalHubMu.Lock()
	h.globalHubValue = isGlobalHub
	h.globalHubUntil = now.Add(globalHubCRDCacheTTL)
	h.globalHubMu.Unlock()
	return isGlobalHub, true
}

// buildAuthentication maps an OpenShift Authentication CR into the /hub
// authentication object (OIDC direct-auth flag and claimMappings).
func buildAuthentication(obj map[string]interface{}) map[string]interface{} {
	if obj == nil {
		return map[string]interface{}{
			"isDirectAuthenticationEnabled": false,
		}
	}
	authType, _, _ := unstructured.NestedString(obj, "spec", "type")
	isOIDC := authType == "OIDC"
	result := map[string]interface{}{
		"isDirectAuthenticationEnabled": isOIDC,
	}
	providers, found, _ := unstructured.NestedSlice(obj, "spec", "oidcProviders")
	if !found || len(providers) == 0 {
		return result
	}
	provider, ok := providers[0].(map[string]interface{})
	if !ok {
		return result
	}
	mappings, found, _ := unstructured.NestedMap(provider, "claimMappings")
	if !found {
		return result
	}
	claimMappings := map[string]interface{}{}
	if username, ok := mappings["username"].(map[string]interface{}); ok {
		entry := map[string]interface{}{}
		if claim, ok := username["claim"].(string); ok {
			entry["claim"] = claim
		}
		if prefix, ok := username["prefix"]; ok {
			entry["prefix"] = prefix
		}
		if prefixPolicy, ok := username["prefixPolicy"].(string); ok {
			entry["prefixPolicy"] = prefixPolicy
		}
		claimMappings["username"] = entry
	}
	if groups, ok := mappings["groups"].(map[string]interface{}); ok {
		entry := map[string]interface{}{}
		if claim, ok := groups["claim"].(string); ok {
			entry["claim"] = claim
		}
		if prefix, ok := groups["prefix"].(string); ok {
			entry["prefix"] = prefix
		}
		claimMappings["groups"] = entry
	}
	if len(claimMappings) > 0 {
		result["claimMappings"] = claimMappings
	}
	return result
}

// clusterVersion serves GET /cluster-version with the hub ClusterVersion desired version.
func (h *Handler) clusterVersion(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	if obj, ok := h.clusterVersionFromCache(); ok {
		_ = json.NewEncoder(w).Encode(clusterVersionPayload(obj))
		return
	}
	obj, err := h.dynamic.Resource(clusterVersionGVR).Get(r.Context(), "version", metav1.GetOptions{})
	if err != nil {
		applog.Logger().Error("get clusterversion failed", "error", err)
		_ = json.NewEncoder(w).Encode(map[string]string{
			"error": "Failed to get cluster version: " + err.Error(),
		})
		return
	}
	_ = json.NewEncoder(w).Encode(clusterVersionPayload(obj))
}

// clusterVersionFromCache returns the "version" ClusterVersion from the informer cache.
func (h *Handler) clusterVersionFromCache() (*unstructured.Unstructured, bool) {
	if h.cache == nil || !h.cache.HasSynced() {
		return nil, false
	}
	items := h.cache.ListByKind("config.openshift.io/v1", "ClusterVersion")
	for i := range items {
		if items[i].GetName() == "version" {
			obj := items[i]
			return &obj, true
		}
	}
	return nil, false
}

// clusterVersionPayload extracts status.desired.version for the JSON response.
func clusterVersionPayload(obj *unstructured.Unstructured) map[string]interface{} {
	payload := map[string]interface{}{}
	if obj == nil {
		return payload
	}
	version, _, _ := unstructured.NestedString(obj.Object, "status", "desired", "version")
	if version != "" {
		payload["version"] = version
	}
	return payload
}

// hypershiftStatus serves GET /hypershift-status (MCE hypershift components + addon health).
func (h *Handler) hypershiftStatus(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	ctx := r.Context()
	hubName := r.URL.Query().Get("hubName")
	if hubName == "" {
		hubName = "local-cluster"
	}

	if components, addon, ok := h.hypershiftFromCache(hubName); ok {
		writeHypershiftStatus(w, processHypershiftStatus(components, addon))
		return
	}

	components, err := hubresources.MCEComponents(ctx, h.dynamic)
	if err != nil {
		if isMissingAPI(err) {
			writeHypershiftStatus(w, processHypershiftStatus(nil, nil))
			return
		}
		applog.Logger().Error("hypershift status mce components failed", "error", err)
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	addon, err := findManagedClusterAddOn(ctx, h.dynamic, hubName, "hypershift-addon")
	if err != nil {
		if apierrors.IsForbidden(err) {
			addon = nil
		} else {
			applog.Logger().Error("hypershift status addon failed", "error", err)
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
	}
	writeHypershiftStatus(w, processHypershiftStatus(components, addon))
}

// writeHypershiftStatus writes the Node-compatible {statusCode, body.isHypershiftEnabled} envelope.
func writeHypershiftStatus(w http.ResponseWriter, enabled bool) {
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"statusCode": http.StatusOK,
		"body": map[string]bool{
			"isHypershiftEnabled": enabled,
		},
	})
}

// hypershiftFromCache returns MCE components and the hypershift-addon for hubName from cache.
func (h *Handler) hypershiftFromCache(hubName string) ([]hubresources.Component, *unstructured.Unstructured, bool) {
	if h.cache == nil || !h.cache.HasSynced() {
		return nil, nil, false
	}
	var components []hubresources.Component
	mces := h.cache.ListByKind("multicluster.openshift.io/v1", "MultiClusterEngine")
	if len(mces) > 0 {
		parsed, err := hubresources.ParseComponents(mces[0].Object)
		if err != nil {
			return nil, nil, false
		}
		components = parsed
	}
	var addon *unstructured.Unstructured
	for _, item := range h.cache.ListByKind("addon.open-cluster-management.io/v1alpha1", "ManagedClusterAddOn") {
		if item.GetNamespace() == hubName && item.GetName() == "hypershift-addon" {
			cp := item
			addon = &cp
			break
		}
	}
	return components, addon, true
}

// processHypershiftStatus is true only when MCE hypershift and hypershift-local-hosting
// are enabled and the hypershift-addon lease condition is healthy.
func processHypershiftStatus(components []hubresources.Component, addon *unstructured.Unstructured) bool {
	if len(components) == 0 {
		return false
	}
	var hypershift, localHosting bool
	for _, c := range components {
		switch c.Name {
		case "hypershift":
			hypershift = c.Enabled
		case "hypershift-local-hosting":
			localHosting = c.Enabled
		}
	}
	if !hypershift || !localHosting {
		return false
	}
	if addon == nil {
		return false
	}
	return isAddOnHealthy(addon)
}

// findManagedClusterAddOn lists ManagedClusterAddOns in namespace and returns the named one.
// Missing addons return nil, nil (not an error).
func findManagedClusterAddOn(ctx context.Context, client dynamic.Interface, namespace, name string) (*unstructured.Unstructured, error) {
	list, err := client.Resource(managedClusterAddOnGVR).Namespace(namespace).List(ctx, metav1.ListOptions{})
	if err != nil {
		return nil, err
	}
	for i := range list.Items {
		if list.Items[i].GetName() == name {
			return &list.Items[i], nil
		}
	}
	return nil, nil
}

// isAddOnHealthy is true when status has ManagedClusterAddOnLeaseUpdated=True.
func isAddOnHealthy(addon *unstructured.Unstructured) bool {
	conditions, found, _ := unstructured.NestedSlice(addon.Object, "status", "conditions")
	if !found {
		return false
	}
	for _, raw := range conditions {
		cond, ok := raw.(map[string]interface{})
		if !ok {
			continue
		}
		reason, _ := cond["reason"].(string)
		status, _ := cond["status"].(string)
		if reason == "ManagedClusterAddOnLeaseUpdated" && status == "True" {
			return true
		}
	}
	return false
}

// mchComponents serves GET /multiclusterhub/components from cache or a live MCH list.
func (h *Handler) mchComponents(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	if components, ok := h.mchComponentsFromCache(); ok {
		writeJSON(w, components)
		return
	}
	components, err := hubresources.MCHComponents(r.Context(), h.dynamic)
	if err != nil {
		if isMissingAPI(err) {
			writeJSON(w, nil)
			return
		}
		applog.Logger().Error("mch components failed", "error", err)
		writeJSON(w, nil)
		return
	}
	writeJSON(w, components)
}

// mchComponentsFromCache parses MulticlusterHub overrides from the informer cache.
func (h *Handler) mchComponentsFromCache() ([]hubresources.Component, bool) {
	if h.cache == nil || !h.cache.HasSynced() {
		return nil, false
	}
	items := h.cache.ListByKind("operator.open-cluster-management.io/v1", "MultiClusterHub")
	if len(items) == 0 {
		return nil, true
	}
	components, err := hubresources.ParseComponents(items[0].Object)
	if err != nil {
		return nil, false
	}
	return components, true
}

// mceComponents serves GET /multiclusterengine/components from cache or a live MCE list.
func (h *Handler) mceComponents(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	if components, ok := h.mceComponentsFromCache(); ok {
		writeJSON(w, components)
		return
	}
	components, err := hubresources.MCEComponents(r.Context(), h.dynamic)
	if err != nil {
		if isMissingAPI(err) {
			writeJSON(w, nil)
			return
		}
		applog.Logger().Error("mce components failed", "error", err)
		writeJSON(w, nil)
		return
	}
	writeJSON(w, components)
}

// mceComponentsFromCache parses MultiClusterEngine overrides from the informer cache.
func (h *Handler) mceComponentsFromCache() ([]hubresources.Component, bool) {
	if h.cache == nil || !h.cache.HasSynced() {
		return nil, false
	}
	items := h.cache.ListByKind("multicluster.openshift.io/v1", "MultiClusterEngine")
	if len(items) == 0 {
		return nil, true
	}
	components, err := hubresources.ParseComponents(items[0].Object)
	if err != nil {
		return nil, false
	}
	hubresources.ApplyStandaloneReadiness(items[0].Object, components)
	return components, true
}

// operatorCheckRequest is the POST /operatorCheck body.
type operatorCheckRequest struct {
	Operator SupportedOperator `json:"operator"`
}

// operatorCheckResponse is the POST /operatorCheck JSON result.
type operatorCheckResponse struct {
	Operator  SupportedOperator `json:"operator"`
	Installed bool              `json:"installed"`
	Version   string            `json:"version,omitempty"`
}

// operatorCheck serves POST /operatorCheck: whether a supported operator is installed.
func (h *Handler) operatorCheck(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		applog.Logger().Error("read operatorCheck body failed", "error", err)
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	var req operatorCheckRequest
	if err = json.Unmarshal(body, &req); err != nil || !isSupportedOperator(req.Operator) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	resp, err := resolveOperatorInstall(r.Context(), h.dynamic, req.Operator)
	if err != nil {
		applog.Logger().Error("operatorCheck failed", "error", err)
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	_ = json.NewEncoder(w).Encode(resp)
}

// isSupportedOperator reports whether op is one of the operatorCheck allowlist values.
func isSupportedOperator(op SupportedOperator) bool {
	switch op {
	case OperatorAnsible, OperatorGitOps, OperatorACM, OperatorKubeVirt:
		return true
	default:
		return false
	}
}

// resolveOperatorInstall looks up Subscriptions first, then ClusterExtensions (OLM v1).
func resolveOperatorInstall(ctx context.Context, client dynamic.Interface, operator SupportedOperator) (operatorCheckResponse, error) {
	subGVR := schema.GroupVersionResource{
		Group:    "operators.coreos.com",
		Version:  "v1alpha1",
		Resource: "subscriptions",
	}
	list, err := client.Resource(subGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		return operatorCheckResponse{}, err
	}
	if installed, version := subscriptionInstall(list.Items, operator); installed {
		return operatorCheckResponse{Operator: operator, Installed: true, Version: version}, nil
	}
	extGVR := schema.GroupVersionResource{
		Group:    "olm.operatorframework.io",
		Version:  "v1",
		Resource: "clusterextensions",
	}
	extList, err := client.Resource(extGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		if apierrors.IsNotFound(err) || apierrors.IsForbidden(err) {
			return operatorCheckResponse{Operator: operator, Installed: false}, nil
		}
		return operatorCheckResponse{}, err
	}
	installed, version := clusterExtensionInstall(extList.Items, operator)
	return operatorCheckResponse{Operator: operator, Installed: installed, Version: version}, nil
}

// subscriptionInstall reports an OLM Subscription as installed when CatalogSourcesUnhealthy=False.
func subscriptionInstall(items []unstructured.Unstructured, operator SupportedOperator) (bool, string) {
	for _, item := range items {
		specName, _, _ := unstructured.NestedString(item.Object, "spec", "name")
		if specName != string(operator) {
			continue
		}
		if !hasCondition(item.Object, "CatalogSourcesUnhealthy", "False") {
			continue
		}
		version, _, _ := unstructured.NestedString(item.Object, "status", "installedCSV")
		return true, version
	}
	return false, ""
}

// clusterExtensionInstall reports an OLM ClusterExtension as installed when Installed=True.
func clusterExtensionInstall(items []unstructured.Unstructured, operator SupportedOperator) (bool, string) {
	for _, item := range items {
		pkg, _, _ := unstructured.NestedString(item.Object, "spec", "source", "catalog", "packageName")
		if pkg != string(operator) {
			continue
		}
		if !hasCondition(item.Object, "Installed", "True") {
			continue
		}
		version, _, _ := unstructured.NestedString(item.Object, "status", "install", "bundle", "version")
		return true, version
	}
	return false, ""
}

// hasCondition is true when status.conditions contains type/status.
func hasCondition(obj map[string]interface{}, condType, status string) bool {
	conditions, found, _ := unstructured.NestedSlice(obj, "status", "conditions")
	if !found {
		return false
	}
	for _, raw := range conditions {
		cond, ok := raw.(map[string]interface{})
		if !ok {
			continue
		}
		t, _ := cond["type"].(string)
		s, _ := cond["status"].(string)
		if t == condType && s == status {
			return true
		}
	}
	return false
}

// apiResourceMeta is one kind entry under an apiVersion in GET /apiPaths.
type apiResourceMeta struct {
	PluralName string `json:"pluralName"`
}

// apiPaths serves GET /apiPaths: discovery map of groupVersion → kind → pluralName.
func (h *Handler) apiPaths(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.AuthenticateRequest(r.Context(), h.base, w, r); !ok {
		return
	}
	_, lists, err := h.discovery.ServerGroupsAndResources()
	if err != nil {
		if discovery.IsGroupDiscoveryFailedError(err) {
			applog.Logger().Warn("apiPaths: some API groups unavailable, returning partial results", "error", err)
		} else {
			applog.Logger().Error("apiPaths discovery failed", "error", err)
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
	}
	result := make(map[string]map[string]apiResourceMeta)
	for _, list := range lists {
		if list == nil {
			continue
		}
		kindMap := make(map[string]apiResourceMeta)
		for _, res := range list.APIResources {
			if strings.Contains(res.Name, "/") {
				continue
			}
			kindMap[res.Kind] = apiResourceMeta{PluralName: res.Name}
		}
		if len(kindMap) == 0 {
			continue
		}
		result[list.GroupVersion] = kindMap
	}
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	_ = json.NewEncoder(w).Encode(result)
}

// writeJSON encodes v as application/json, writing the literal null for a nil value.
func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set(httpx.HeaderContentType, httpx.MIMEJSON)
	if v == nil {
		_, _ = w.Write([]byte("null"))
		return
	}
	_ = json.NewEncoder(w).Encode(v)
}

// isMissingAPI treats NoMatch and NotFound as "CRD/API not installed" for soft failures.
func isMissingAPI(err error) bool {
	return meta.IsNoMatchError(err) || apierrors.IsNotFound(err)
}
