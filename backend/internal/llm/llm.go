// Package llm is a minimal OpenAI-compatible chat client (DeepSeek).
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"ctf-platform/backend/internal/config"
)

type Mode string

const (
	ModeGenerator Mode = "generator"
	ModePrompt    Mode = "prompt"
)

type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type Options struct {
	Messages    []Message
	JSON        bool
	Temperature float64
	MaxTokens   int
	Mode        Mode
}

type Client struct {
	baseURL string
	apiKey  string
	models  map[Mode]string
	http    *http.Client
}

func New(cfg *config.Config) (*Client, error) {
	if strings.TrimSpace(cfg.DeepseekAPIKey) == "" {
		return nil, fmt.Errorf("DEEPSEEK_API_KEY is required. Add it to the root .env file or the deployment secret store")
	}
	c := &Client{
		baseURL: strings.TrimRight(cfg.DeepseekBaseURL, "/"),
		apiKey:  cfg.DeepseekAPIKey,
		models: map[Mode]string{
			ModeGenerator: cfg.DeepseekGeneratorModel,
			ModePrompt:    cfg.DeepseekPromptModel,
		},
		http: &http.Client{Timeout: 5 * time.Minute},
	}
	slog.Info("LLM configured", "generator", c.models[ModeGenerator], "prompt", c.models[ModePrompt], "baseURL", c.baseURL)
	return c, nil
}

func (c *Client) Model(mode Mode) string {
	if m, ok := c.models[mode]; ok {
		return m
	}
	return "unconfigured"
}

func (c *Client) Chat(ctx context.Context, o Options) (string, error) {
	if o.Mode == "" {
		o.Mode = ModeGenerator
	}
	if o.Temperature == 0 {
		o.Temperature = 0.7
	}
	if o.MaxTokens == 0 {
		o.MaxTokens = 4096
	}
	body := map[string]any{
		"model":       c.models[o.Mode],
		"messages":    o.Messages,
		"temperature": o.Temperature,
		"max_tokens":  o.MaxTokens,
	}
	if o.JSON {
		body["response_format"] = map[string]string{"type": "json_object"}
	}
	payload, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/chat/completions", bytes.NewReader(payload))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	resp, err := c.http.Do(req)
	if err != nil {
		slog.Error("LLM request failed", "err", err)
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return "", fmt.Errorf("llm http %d: %s", resp.StatusCode, truncate(string(raw), 300))
	}
	var out struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", err
	}
	if len(out.Choices) == 0 {
		return "", nil
	}
	return out.Choices[0].Message.Content, nil
}

// ChatJSON retries until the model returns parseable JSON.
func (c *Client) ChatJSON(ctx context.Context, o Options, dst any, retries int) error {
	o.JSON = true
	var raw string
	for attempt := 0; attempt <= retries; attempt++ {
		var err error
		raw, err = c.Chat(ctx, o)
		if err != nil {
			return err
		}
		if err := json.Unmarshal([]byte(raw), dst); err == nil {
			return nil
		}
		slog.Warn("JSON parse failed, retrying", "attempt", attempt+1, "of", retries+1)
	}
	return fmt.Errorf("LLM returned invalid JSON after %d attempts: %s", retries+1, truncate(raw, 200))
}

type Health struct {
	OK       bool   `json:"ok"`
	Model    string `json:"model"`
	Provider string `json:"provider"`
}

func (c *Client) Health(ctx context.Context) Health {
	model := c.models[ModeGenerator]
	res, err := c.Chat(ctx, Options{
		Mode: ModeGenerator, MaxTokens: 10,
		Messages: []Message{{Role: "user", Content: "Reply with only: OK"}},
	})
	if err != nil {
		return Health{OK: false, Model: model, Provider: c.baseURL}
	}
	return Health{OK: strings.Contains(strings.ToLower(res), "ok"), Model: model, Provider: c.baseURL}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
