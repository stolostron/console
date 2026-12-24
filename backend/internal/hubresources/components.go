// Copyright Contributors to the Open Cluster Management project

package hubresources

import (
	"context"
	"fmt"

	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/client-go/dynamic"
)

// Component is an MCH/MCE override component entry.
// Ready is set only for the Standalone CAPOA+CAPK components. Nil means this
// response does not report deployment readiness.
type Component struct {
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	Ready   *bool  `json:"ready,omitempty"`
}

// standaloneComponentDeployments maps MCE spec component names to the
// status.components Deployment names the operator reports for them.
var standaloneComponentDeployments = map[string][]string{
	"cluster-api": {"capi-controller-manager"},
	// MCE 5.1 exposes CAPK only as the preview component (backplane-operator#4567).
	// The unreleased stable name maps to the same deployment.
	"cluster-api-provider-kubevirt":         {"mce-capk-controller-manager"},
	"cluster-api-provider-kubevirt-preview": {"mce-capk-controller-manager"},
	"cluster-api-provider-openshift-assisted": {
		"capoa-bootstrap-controller-manager",
		"capoa-controlplane-controller-manager",
	},
}

// MCHComponents returns spec.overrides.components from the first MulticlusterHub.
func MCHComponents(ctx context.Context, client dynamic.Interface) ([]Component, error) {
	if client == nil {
		return nil, fmt.Errorf("kubernetes dynamic client is required")
	}
	list, err := client.Resource(mchGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		return nil, err
	}
	if len(list.Items) == 0 {
		return nil, nil
	}
	return ParseComponents(list.Items[0].Object)
}

// MCEComponents returns spec.overrides.components from the first MultiClusterEngine.
// Standalone CAPOA+CAPK entries also include deployment readiness from status.components.
func MCEComponents(ctx context.Context, client dynamic.Interface) ([]Component, error) {
	if client == nil {
		return nil, fmt.Errorf("kubernetes dynamic client is required")
	}
	list, err := client.Resource(mceGVR).List(ctx, metav1.ListOptions{})
	if err != nil {
		return nil, err
	}
	if len(list.Items) == 0 {
		return nil, nil
	}
	components, err := ParseComponents(list.Items[0].Object)
	if err != nil {
		return nil, err
	}
	ApplyStandaloneReadiness(list.Items[0].Object, components)
	return components, nil
}

// ParseComponents reads spec.overrides.components from an MCH or MCE object.
func ParseComponents(obj map[string]interface{}) ([]Component, error) {
	raw, found, err := unstructured.NestedSlice(obj, "spec", "overrides", "components")
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, nil
	}
	out := make([]Component, 0, len(raw))
	for _, item := range raw {
		m, ok := item.(map[string]interface{})
		if !ok {
			continue
		}
		name, _ := m["name"].(string)
		enabled, _ := m["enabled"].(bool)
		out = append(out, Component{Name: name, Enabled: enabled})
	}
	return out, nil
}

// ApplyStandaloneReadiness sets Ready from status.components for the Standalone
// CAPOA+CAPK components. A component is ready only when every mapped deployment
// has type Available and status True. NotPresent does not count. Other
// components are left unset so MCH and unrelated MCE entries omit ready.
func ApplyStandaloneReadiness(obj map[string]interface{}, components []Component) {
	if len(components) == 0 {
		return
	}
	available := availableDeployments(obj)
	for i := range components {
		deployments, tracked := standaloneComponentDeployments[components[i].Name]
		if !tracked {
			continue
		}
		ready := true
		for _, name := range deployments {
			if !available[name] {
				ready = false
				break
			}
		}
		components[i].Ready = &ready
	}
}

// availableDeployments is the set of status.components names whose condition is Available=True.
func availableDeployments(obj map[string]interface{}) map[string]bool {
	out := map[string]bool{}
	raw, found, err := unstructured.NestedSlice(obj, "status", "components")
	if err != nil || !found {
		return out
	}
	for _, item := range raw {
		entry, ok := item.(map[string]interface{})
		if !ok {
			continue
		}
		name, _ := entry["name"].(string)
		conditionType, _ := entry["type"].(string)
		status, _ := entry["status"].(string)
		if name != "" && conditionType == "Available" && status == "True" {
			out[name] = true
		}
	}
	return out
}
