package generator

import (
	_ "embed"
	"encoding/json"
)

//go:embed blueprints.json
var blueprintsJSON []byte

type Blueprint struct {
	Category               string   `json:"category"`
	ChallengeType          string   `json:"challengeType"`
	SystemPrompt           string   `json:"systemPrompt"`
	CategoryGuidance       string   `json:"categoryGuidance"`
	ExampleVulnerabilities []string `json:"exampleVulnerabilities"`
}

type blueprintFile struct {
	Categories []string             `json:"categories"`
	Blueprints map[string]Blueprint `json:"blueprints"`
	Machine    Blueprint            `json:"machine"`
}

var bp = func() blueprintFile {
	var f blueprintFile
	if err := json.Unmarshal(blueprintsJSON, &f); err != nil {
		panic("generator: invalid blueprints.json: " + err.Error())
	}
	return f
}()

// GetBlueprint mirrors the Nest helper: machines share one blueprint, unknown categories fall back to misc.
func GetBlueprint(category, typ string) Blueprint {
	if typ == "machine" {
		return bp.Machine
	}
	if b, ok := bp.Blueprints[category]; ok {
		return b
	}
	return bp.Blueprints["misc"]
}

// Categories lists the CTF categories in declaration order.
func Categories() []string { return append([]string(nil), bp.Categories...) }

var MachineCategories = []string{"boot2root", "web-machine", "iot-machine", "active-directory", "raspberry-pi"}
