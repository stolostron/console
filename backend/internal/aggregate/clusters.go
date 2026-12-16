// Copyright Contributors to the Open Cluster Management project

package aggregate

import (
	"net/url"
	"strconv"
	"strings"
)

const argoAgentPrincipalResourceProxyURL = "https://openshift-gitops-agent-principal-resource-proxy.openshift-gitops.svc"

// Cluster is the aggregator subset of a managed cluster.
type Cluster struct {
	Name          string
	KubeAPIServer string
	ConsoleURL    string
}

// clusters builds the aggregator's cluster list by merging ManagedClusters,
// ClusterDeployments, ManagedClusterInfos, and HostedClusters from the informer cache.
func (e *Engine) clusters() []Cluster {
	managed := e.listKind("cluster.open-cluster-management.io/v1", "ManagedCluster")
	cds := e.listKind("hive.openshift.io/v1", "ClusterDeployment")
	infos := e.listKind("internal.open-cluster-management.io/v1beta1", "ManagedClusterInfo")
	hosted := e.listKind("hypershift.openshift.io/v1beta1", "HostedCluster")

	filteredCD := make([]map[string]any, 0, len(cds))
	for _, cd := range cds {
		skip := false
		if owners, _ := metaMap(cd)["ownerReferences"].([]any); len(owners) > 0 {
			for _, o := range owners {
				om, _ := o.(map[string]any)
				if strVal(om["kind"]) == "AgentCluster" {
					skip = true
					break
				}
			}
		}
		if !skip {
			filteredCD = append(filteredCD, cd)
		}
	}

	names := map[string]struct{}{}
	add := func(n string) {
		if n != "" {
			names[n] = struct{}{}
		}
	}
	for _, cd := range filteredCD {
		add(metaName(cd))
	}
	for _, mc := range infos {
		add(metaName(mc))
	}
	for _, mc := range managed {
		add(metaName(mc))
	}
	for _, hc := range hosted {
		add(metaName(hc))
	}

	mcMap := keyByName(managed)
	hcMap := keyByName(hosted)
	cdMap := keyByName(filteredCD)
	infoMap := keyByName(infos)

	out := make([]Cluster, 0, len(names))
	for name := range names {
		cd := cdMap[name]
		mc := mcMap[name]
		info := infoMap[name]
		hc := hcMap[name]
		out = append(out, Cluster{
			Name:          firstNonEmpty(metaName(cd), metaName(mc), metaName(info), metaName(hc)),
			KubeAPIServer: kubeAPIServer(cd, info),
			ConsoleURL:    consoleURL(cd, info, mc, hc),
		})
	}
	return out
}

// keyByName indexes unstructured objects by their metadata.name.
func keyByName(items []map[string]any) map[string]map[string]any {
	out := map[string]map[string]any{}
	for _, item := range items {
		if n := metaName(item); n != "" {
			out[n] = item
		}
	}
	return out
}

// firstNonEmpty returns the first non-empty string from vals.
func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

// kubeAPIServer resolves a cluster's kube-apiserver URL from ClusterDeployment
// or ManagedClusterInfo, falling back to a constructed "api.<name>.<baseDomain>" URL.
func kubeAPIServer(cd, info map[string]any) string {
	if u := nestedString(cd, "status", "apiURL"); u != "" {
		return u
	}
	if u := nestedString(info, "spec", "masterEndpoint"); u != "" {
		return u
	}
	cn := nestedString(cd, "spec", "clusterName")
	bd := nestedString(cd, "spec", "baseDomain")
	return "https://api." + cn + "." + bd
}

// consoleURL resolves a cluster's OpenShift console URL from cluster claims,
// ClusterDeployment, ManagedClusterInfo, or HostedCluster.
func consoleURL(cd, info, mc, hosted map[string]any) string {
	if claims := nestedSlice(mc, "status", "clusterClaims"); len(claims) > 0 {
		for _, raw := range claims {
			claim, _ := raw.(map[string]any)
			if strVal(claim["name"]) == "consoleurl.cluster.open-cluster-management.io" {
				if v := strVal(claim["value"]); v != "" {
					return v
				}
			}
		}
	}
	if u := nestedString(cd, "status", "webConsoleURL"); u != "" {
		return u
	}
	if u := nestedString(info, "status", "consoleURL"); u != "" {
		return u
	}
	return hypershiftConsoleURL(hosted)
}

// hypershiftConsoleURL constructs the console URL for a HyperShift HostedCluster.
func hypershiftConsoleURL(hosted map[string]any) string {
	if hosted == nil {
		return ""
	}
	name := metaName(hosted)
	base := nestedString(hosted, "spec", "dns", "baseDomain")
	if name == "" || base == "" {
		return ""
	}
	return "https://console-openshift-console.apps." + name + "." + base
}

// clusterMap returns ManagedCluster objects keyed by metadata.name.
func (e *Engine) clusterMap() map[string]map[string]any {
	out := map[string]map[string]any{}
	for _, c := range e.listKind("cluster.open-cluster-management.io/v1", "ManagedCluster") {
		if n := metaName(c); n != "" {
			out[n] = c
		}
	}
	return out
}

// applicationClusters resolves the target clusters for an application based on
// its type: Flux/OCP use status.cluster, Argo uses spec.destination, AppSet
// uses push/pull model, and Subscription uses PlacementDecisions.
func (e *Engine) applicationClusters(obj map[string]any, typ string, subscriptions, placementDecisions []map[string]any, local *Cluster, clusters []Cluster) []string {
	switch typ {
	case kindFlux, kindOpenShift, kindOpenShiftDefault:
		if st, _ := obj["status"].(map[string]any); st != nil {
			if c := strVal(st["cluster"]); c != "" {
				return []string{c}
			}
		}
	case kindArgo:
		return []string{e.argoCluster(obj, clusters)}
	case kindAppSet:
		key := appSetMapKey(metaNamespace(obj), metaName(obj))
		if isArgoPullModel(obj) {
			return argoPullModelClusters(e.pulledAppSetMap[key])
		}
		return e.argoPushModelClusters(e.appSetAppsMap[key], local, clusters)
	case kindSubscriptionApp:
		return subscriptionClusters(obj, subscriptions, placementDecisions)
	}
	return []string{e.hubClusterName()}
}

// isArgoPullModel returns true if the ApplicationSet uses OCM pull-model
// (apps.open-cluster-management.io/ocm-managed-cluster annotation on the template).
func isArgoPullModel(obj map[string]any) bool {
	return nestedString(obj, "spec", "template", "metadata", "annotations", "apps.open-cluster-management.io/ocm-managed-cluster") != ""
}

// argoPullModelClusters collects unique cluster names from Search items for
// pull-model ApplicationSets.
func argoPullModelClusters(apps []map[string]any) []string {
	set := map[string]struct{}{}
	for _, app := range apps {
		if c := searchStr(app, "cluster"); c != "" {
			set[c] = struct{}{}
		}
	}
	return setKeys(set)
}

// argoPushModelClusters resolves target clusters for push-model ApplicationSet
// child Applications by inspecting each child's spec.destination.
func (e *Engine) argoPushModelClusters(resources []map[string]any, local *Cluster, managed []Cluster) []string {
	set := map[string]struct{}{}
	localName := ""
	if local != nil {
		localName = local.Name
	}
	for _, resource := range resources {
		// old push model saved cluster here: status.cluster
		// but new agent push model uses spec.destination with agentName query param
		clusterHint := nestedString(resource, "status", "cluster")
		dest := nestedMap(resource, "spec", "destination")
		destName := strVal(dest["name"])
		destServer := strVal(dest["server"])
		if clusterHint == "" {
			clusterHint = argoAgentName(destServer)
		}
		isRemote := clusterHint != ""
		if (destName == "in-cluster" || destName == localName || isLocalClusterURL(destServer, local)) && !isRemote {
			set[localName] = struct{}{}
			continue
		}
		if isRemote {
			set[e.argoDestinationCluster(dest, managed, clusterHint, localName)] = struct{}{}
			continue
		}
		set[e.argoDestinationCluster(dest, managed, "", localName)] = struct{}{}
	}
	return setKeys(set)
}

func argoAgentName(destServer string) string {
	if !strings.Contains(destServer, argoAgentPrincipalResourceProxyURL) {
		return ""
	}
	serverURL, err := url.Parse(destServer)
	if err != nil {
		return ""
	}
	return serverURL.Query().Get("agentName")
}

// isLocalClusterURL returns true if raw matches the hub's kube-apiserver URL
// (kubernetes.default.svc or the local cluster's API hostname).
func isLocalClusterURL(raw string, local *Cluster) bool {
	if raw == "https://kubernetes.default.svc" {
		return true
	}
	localHost := "localhost"
	if local != nil && local.ConsoleURL != "" {
		if u, err := url.Parse(local.ConsoleURL); err == nil {
			localHost = u.Host
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" {
		return false
	}
	host := u.Hostname()
	idx := strings.Index(host, "api.")
	if idx < 0 {
		return strings.Contains(localHost, host)
	}
	hostnameWithoutAPI := host[idx+4:]
	if hostnameWithoutAPI == "" {
		return false
	}
	return strings.Contains(localHost, hostnameWithoutAPI)
}

// subscriptionClusters resolves target clusters for an ACM Subscription app
// by walking the subscription → placement → PlacementDecision chain.
func subscriptionClusters(obj map[string]any, subscriptions, placementDecisions []map[string]any) []string {
	set := map[string]struct{}{}
	ann := strVal(metaAnnotations(obj)["apps.open-cluster-management.io/subscriptions"])
	if ann == "" {
		return nil
	}
	subs := strings.Split(ann, ",")
	for _, sa := range subs {
		if isLocalSubscription(sa, subs) {
			continue
		}
		details := strings.Split(sa, "/")
		if len(details) < 2 {
			continue
		}
		for _, sub := range subscriptions {
			if metaName(sub) != details[1] || metaNamespace(sub) != details[0] {
				continue
			}
			placementRef := nestedString(sub, "spec", "placement", "placementRef", "name")
			for _, pd := range placementDecisions {
				labels := metaLabels(pd)
				if strVal(labels["cluster.open-cluster-management.io/placement"]) != placementRef {
					continue
				}
				for _, d := range nestedSlice(pd, "status", "decisions") {
					dm, _ := d.(map[string]any)
					if n := strVal(dm["clusterName"]); n != "" {
						set[n] = struct{}{}
					}
				}
			}
		}
	}
	return setKeys(set)
}

// isLocalSubscription returns true if subName ends with "-local" and the base
// name (without the suffix) exists in subList, indicating a local override.
func isLocalSubscription(subName string, subList []string) bool {
	const suffix = "-local"
	if !strings.HasSuffix(subName, suffix) {
		return false
	}
	base := subName[:len(subName)-len(suffix)]
	for _, s := range subList {
		if s == base {
			return true
		}
	}
	return false
}

// argoCluster resolves the target cluster for a standalone Argo CD Application
// using status.cluster, then spec.destination.
func (e *Engine) argoCluster(obj map[string]any, clusters []Cluster) string {
	if c := nestedString(obj, "status", "cluster"); c != "" {
		return c
	}
	dest := nestedMap(obj, "spec", "destination")
	hub := e.hubClusterName()
	if strVal(dest["name"]) == "in-cluster" || strVal(dest["name"]) == hub || strVal(dest["server"]) == "https://kubernetes.default.svc" {
		return hub
	}
	return e.argoDestinationCluster(dest, clusters, nestedString(obj, "status", "cluster"), hub)
}

// argoDestinationCluster maps an Argo spec.destination (server URL or name) to
// a managed cluster name. It checks agent principal resource proxy and
// cluster-proxy-addon URLs first, then kube-apiserver URLs, and falls back to
// the destination name.
func (e *Engine) argoDestinationCluster(dest map[string]any, clusters []Cluster, cluster, hubName string) string {
	if dest == nil {
		return "unknown"
	}
	serverAPI := strVal(dest["server"])
	if serverAPI != "" {
		if cluster != "" && strings.Contains(serverAPI, argoAgentPrincipalResourceProxyURL) {
			return cluster
		}
		if serverAPI == "https://kubernetes.default.svc" {
			if cluster != "" {
				return cluster
			}
			return hubName
		}
		if svc := e.clusterProxyService(); svc != nil {
			for _, cls := range clusters {
				if clusterProxyURL(svc, cls.Name) == serverAPI {
					return cls.Name
				}
			}
		} else {
			for _, cls := range clusters {
				if cls.KubeAPIServer == serverAPI {
					return cls.Name
				}
			}
		}
		return "unknown"
	}
	clusterName := strVal(dest["name"])
	if clusterName == "" {
		clusterName = "unknown"
	}
	if cluster != "" && (clusterName == "in-cluster" || clusterName == hubName) {
		clusterName = cluster
	}
	if clusterName == "in-cluster" {
		clusterName = hubName
	}
	return clusterName
}

// clusterProxyService returns the cluster-proxy-addon-user Service from the
// informer cache, or nil if not found.
func (e *Engine) clusterProxyService() map[string]any {
	for _, s := range e.listKind("v1", "Service") {
		if metaName(s) == "cluster-proxy-addon-user" && metaNamespace(s) == "multicluster-engine" {
			return s
		}
	}
	return nil
}

// clusterProxyURL constructs the cluster-proxy-addon-user URL for a managed cluster.
func clusterProxyURL(service map[string]any, cluster string) string {
	if service == nil || cluster == "" {
		return ""
	}
	port := 9092
	if ports := nestedSlice(service, "spec", "ports"); len(ports) > 0 {
		if p, ok := ports[0].(map[string]any); ok {
			switch v := p["port"].(type) {
			case int64:
				port = int(v)
			case float64:
				port = int(v)
			case int:
				port = v
			}
		}
	}
	return "https://cluster-proxy-addon-user.multicluster-engine.svc.cluster.local:" + strconv.Itoa(port) + "/" + cluster
}

// setKeys converts a string set to a slice of its keys.
func setKeys(set map[string]struct{}) []string {
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	return out
}
