package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Helms-AI/agent-bus/internal/version"
	"github.com/Helms-AI/mcp-kit-go/audit"
	"github.com/Helms-AI/mcp-kit-go/guards"
)

// OperationSpec v1 typed contract matching
// https://github.com/Helms-AI/mcp-kit/blob/main/schemas/mcp-operation-spec.v1.json
type OperationSpecDocument struct {
	SpecVersion string          `json:"specVersion"`
	Service     ServiceMetadata `json:"service"`
	Operations  []OperationSpec `json:"operations"`
}

type ServiceMetadata struct {
	Name        string `json:"name"`
	ToolPrefix  string `json:"toolPrefix"`
	Version     string `json:"version"`
	Description string `json:"description,omitempty"`
}

type OperationSpec struct {
	ID           string          `json:"id"`
	CLI          CLISpec         `json:"cli"`
	MCP          MCPSpec         `json:"mcp"`
	Policy       PolicySpec      `json:"policy"`
	InputSchema  map[string]any  `json:"inputSchema"`
	OutputSchema map[string]any  `json:"outputSchema"`
	Compaction   *CompactionSpec `json:"compaction,omitempty"`
}

type CLISpec struct {
	Path    []string `json:"path"`
	Summary string   `json:"summary,omitempty"`
}

type MCPSpec struct {
	Name                string `json:"name"`
	Title               string `json:"title"`
	Description         string `json:"description"`
	ReadOnlyDescription string `json:"readOnlyDescription,omitempty"`
}

type PolicySpec struct {
	Access     string `json:"access"`
	Audit      bool   `json:"audit"`
	Idempotent bool   `json:"idempotent"`
}

type CompactionSpec struct {
	ReturnsRecord bool `json:"returnsRecord,omitempty"`
	MaxBytes      int  `json:"maxBytes,omitempty"`
}

var (
	reServiceName = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	reToolPrefix  = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
	reOpID        = regexp.MustCompile(`^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_-]*)*$`)
	reCLIPathSeg  = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
	reMCPName     = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
	reHexReqID    = regexp.MustCompile(`^[0-9a-f]{32}$`)
)

func cliPathForTool(name string) []string {
	overrides := map[string][]string{
		"adapter_pause":               {"pause"},
		"adapter_resume":              {"resume"},
		"setup_configure":             {"setup"},
		"setup_status":                {"setup", "status"},
		"operator_handoff":            {"host"},
		"identity_set_presence":       {"identity", "presence"},
		"extension_update_config":     {"extension", "config"},
		"extension_supervisor_status": {"extension", "supervisor"},
		"enroll_auto_pause":           {"enroll", "auto"},
		"service_control":             {"service"},
		"update_status":               {"update-status"},
		"retry_acks":                  {"retry-acks"},
	}
	if p, ok := overrides[name]; ok {
		return p
	}
	groups := []string{
		"identity", "protocol", "room", "extension", "nats",
		"enroll", "invite", "spi", "service", "update", "config", "host",
	}
	for _, g := range groups {
		if rest, ok := strings.CutPrefix(name, g+"_"); ok && rest != "" {
			return []string{g, strings.ReplaceAll(rest, "_", "-")}
		}
	}
	return []string{strings.ReplaceAll(name, "_", "-")}
}

func titleFromToolName(name string) string {
	parts := strings.Split(name, "_")
	for i, p := range parts {
		if len(p) > 0 {
			parts[i] = strings.ToUpper(p[:1]) + p[1:]
		}
	}
	return strings.Join(parts, " ")
}

func summaryFromDescription(desc string) string {
	trimmed := strings.TrimSpace(desc)
	if idx := strings.Index(trimmed, ". "); idx > 0 {
		return trimmed[:idx+1]
	}
	return trimmed
}

func policyForTool(def ToolDef) PolicySpec {
	access := "write"
	if isToolReadOnly(def) {
		access = "read"
	} else if def.Annotations != nil {
		if dest, ok := def.Annotations["destructiveHint"].(bool); ok && dest {
			access = "destructive"
		}
	}
	idempotent := access == "read"
	if def.Annotations != nil {
		if idem, ok := def.Annotations["idempotentHint"].(bool); ok {
			idempotent = idem
		}
	}
	return PolicySpec{
		Access:     access,
		Audit:      true,
		Idempotent: idempotent,
	}
}

func canonicalizeMap(t *testing.T, v map[string]any) map[string]any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal schema: %v", err)
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatalf("unmarshal schema: %v", err)
	}
	return out
}

func buildOperationSpec(t *testing.T, srv *Server) OperationSpecDocument {
	t.Helper()
	tools := srv.Tools.List()
	ops := make([]OperationSpec, 0, len(tools))
	for _, def := range tools {
		ops = append(ops, OperationSpec{
			ID: strings.ReplaceAll(def.Name, "_", "."),
			CLI: CLISpec{
				Path:    cliPathForTool(def.Name),
				Summary: summaryFromDescription(def.Description),
			},
			MCP: MCPSpec{
				Name:        def.Name,
				Title:       titleFromToolName(def.Name),
				Description: def.Description,
			},
			Policy:       policyForTool(def),
			InputSchema:  canonicalizeMap(t, def.InputSchema),
			OutputSchema: map[string]any{"type": "object"},
		})
	}
	return OperationSpecDocument{
		SpecVersion: "1.0.0",
		Service: ServiceMetadata{
			Name:        "agent-bus",
			ToolPrefix:  "agent_bus",
			Version:     version.Version,
			Description: "Single-binary Go inter-agent messaging bus with in-process MCP stdio server and NATS JetStream backbone.",
		},
		Operations: ops,
	}
}

func repoRoot(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot resolve caller path")
	}
	return filepath.Clean(filepath.Join(filepath.Dir(file), "..", ".."))
}

// Layer 3: Black-box stdio JSON-RPC TCK verifying initialize, tools/list,
// read-only gating (env, x-mcp-read-only header, static option), audit hook,
// request IDs, and CLI <-> MCP parity.
func TestLayer3StdioBlackBoxTCK(t *testing.T) {
	t.Parallel()

	t.Run("initialize_tools_list_and_audit_on_stdio_pipe", func(t *testing.T) {
		t.Parallel()
		cwd := t.TempDir()
		aw := audit.NewMemoryWriter()
		srv := NewServer(ServerOptions{
			CWD:         cwd,
			Env:         map[string]string{"HOME": cwd, "AGENT_BUS_AGENT": "tck-agent"},
			AuditWriter: aw,
		})

		inR, inW := io.Pipe()
		outR, outW := io.Pipe()
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		done := make(chan error, 1)
		go func() {
			done <- srv.Serve(ctx, inR, outW)
			_ = outW.Close()
		}()

		enc := json.NewEncoder(inW)
		dec := json.NewDecoder(outR)

		sendReq := func(req map[string]any) map[string]any {
			t.Helper()
			if err := enc.Encode(req); err != nil {
				t.Fatalf("encode request: %v", err)
			}
			var resp map[string]any
			if err := dec.Decode(&resp); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			return resp
		}

		// 1. initialize
		initResp := sendReq(map[string]any{
			"jsonrpc": "2.0",
			"id":      1,
			"method":  "initialize",
			"params": map[string]any{
				"protocolVersion": "2025-11-25",
				"clientInfo":      map[string]any{"name": "tck-client", "version": "1.0.0"},
			},
		})
		res, _ := initResp["result"].(map[string]any)
		info, _ := res["serverInfo"].(map[string]any)
		if info["name"] != "agent-bus" {
			t.Fatalf("expected serverInfo.name=agent-bus, got %+v", info)
		}
		if res["protocolVersion"] != "2025-11-25" {
			t.Fatalf("unexpected protocolVersion: %v", res["protocolVersion"])
		}

		// 2. tools/list
		listResp := sendReq(map[string]any{
			"jsonrpc": "2.0",
			"id":      2,
			"method":  "tools/list",
			"params":  map[string]any{},
		})
		listRes, _ := listResp["result"].(map[string]any)
		tools, _ := listRes["tools"].([]any)
		if len(tools) == 0 {
			t.Fatal("tools/list returned empty list")
		}
		seen := make(map[string]bool, len(tools))
		for _, raw := range tools {
			tm, _ := raw.(map[string]any)
			name, _ := tm["name"].(string)
			if !reMCPName.MatchString(name) {
				t.Errorf("tool name %q fails snake_case pattern", name)
			}
			if seen[name] {
				t.Errorf("duplicate tool name %q", name)
			}
			seen[name] = true
		}

		// 3. Read-only tool succeeds and emits audit entry with auto-generated RequestID
		verResp := sendReq(map[string]any{
			"jsonrpc": "2.0",
			"id":      3,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "version",
				"arguments": map[string]any{},
			},
		})
		verRes, _ := verResp["result"].(map[string]any)
		if verRes["isError"] == true {
			t.Fatalf("version tool failed unexpectedly: %+v", verRes)
		}

		// 4. Read-only header blocks mutating tool and preserves x-request-id
		const customReqID = "req-tck-readonly-001"
		blockedResp := sendReq(map[string]any{
			"jsonrpc": "2.0",
			"id":      4,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "send",
				"arguments": map[string]any{"to": "peer", "marker": "info", "subject": "hello"},
				"_meta": map[string]any{
					guards.ReadOnlyHeader:  "true",
					guards.RequestIDHeader: customReqID,
				},
			},
		})
		blockedRes, _ := blockedResp["result"].(map[string]any)
		if blockedRes["isError"] != true {
			t.Fatalf("expected send to be blocked under %s=true, got %+v", guards.ReadOnlyHeader, blockedRes)
		}

		// 5. Nested _meta.headers also enforces read-only header
		blockedNestedResp := sendReq(map[string]any{
			"jsonrpc": "2.0",
			"id":      5,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "room_create",
				"arguments": map[string]any{"room": "ops"},
				"_meta": map[string]any{
					"headers": map[string]any{
						guards.ReadOnlyHeader: true,
					},
				},
			},
		})
		blockedNestedRes, _ := blockedNestedResp["result"].(map[string]any)
		if blockedNestedRes["isError"] != true {
			t.Fatalf("expected room_create to be blocked under nested %s, got %+v", guards.ReadOnlyHeader, blockedNestedRes)
		}

		_ = inW.Close()
		if err := <-done; err != nil {
			t.Fatalf("Serve returned error on EOF: %v", err)
		}

		entries := aw.Entries()
		if len(entries) != 3 {
			t.Fatalf("expected 3 audit entries, got %d: %+v", len(entries), entries)
		}
		if entries[0].Tool != "version" || entries[0].Status != audit.StatusOK || entries[0].Write {
			t.Errorf("unexpected version audit entry: %+v", entries[0])
		}
		if !reHexReqID.MatchString(entries[0].RequestID) {
			t.Errorf("expected 32-hex auto RequestID, got %q", entries[0].RequestID)
		}
		if entries[1].Tool != "send" || entries[1].Status != audit.StatusBlocked || !entries[1].ReadOnly || !entries[1].Write {
			t.Errorf("unexpected blocked send audit entry: %+v", entries[1])
		}
		if entries[1].RequestID != customReqID {
			t.Errorf("expected RequestID=%q, got %q", customReqID, entries[1].RequestID)
		}
		if entries[2].Tool != "room_create" || entries[2].Status != audit.StatusBlocked || !entries[2].ReadOnly {
			t.Errorf("unexpected blocked room_create audit entry: %+v", entries[2])
		}
	})

	t.Run("env_and_static_read_only_gating", func(t *testing.T) {
		t.Parallel()
		cwd := t.TempDir()
		aw := audit.NewMemoryWriter()
		env := map[string]string{
			"HOME":      cwd,
			EnvReadOnly: "true",
		}
		srv := NewServer(ServerOptions{
			CWD:         cwd,
			Env:         env,
			AuditWriter: aw,
		})

		// Read-only tool allowed under AGENT_BUS_READ_ONLY=true
		resp := srv.HandleRequest(context.Background(), RPCRequest{
			JSONRPC: "2.0",
			ID:      1,
			Method:  "tools/call",
			Params:  map[string]any{"name": "version", "arguments": map[string]any{}},
		}, env, nil)
		res, _ := resp["result"].(map[string]any)
		if res["isError"] == true {
			t.Fatalf("read-only tool should succeed under %s=true: %+v", EnvReadOnly, res)
		}

		// Write tool blocked under AGENT_BUS_READ_ONLY=true
		resp = srv.HandleRequest(context.Background(), RPCRequest{
			JSONRPC: "2.0",
			ID:      2,
			Method:  "tools/call",
			Params:  map[string]any{"name": "send", "arguments": map[string]any{"to": "peer", "marker": "info", "subject": "blocked"}},
		}, env, nil)
		res, _ = resp["result"].(map[string]any)
		if res["isError"] != true {
			t.Fatalf("write tool should be blocked under %s=true: %+v", EnvReadOnly, res)
		}

		// Static ServerOptions.ReadOnly also blocks writes even without env or header
		staticAW := audit.NewMemoryWriter()
		staticSrv := NewServer(ServerOptions{
			CWD:         cwd,
			Env:         map[string]string{"HOME": cwd},
			ReadOnly:    true,
			AuditWriter: staticAW,
		})
		resp = staticSrv.HandleRequest(context.Background(), RPCRequest{
			JSONRPC: "2.0",
			ID:      3,
			Method:  "tools/call",
			Params:  map[string]any{"name": "send", "arguments": map[string]any{"to": "peer", "marker": "info", "subject": "blocked"}},
		}, map[string]string{"HOME": cwd}, nil)
		res, _ = resp["result"].(map[string]any)
		if res["isError"] != true {
			t.Fatalf("write tool should be blocked under ServerOptions.ReadOnly: %+v", res)
		}
		if entries := staticAW.Entries(); len(entries) != 1 || entries[0].Status != audit.StatusBlocked {
			t.Fatalf("expected 1 blocked audit entry, got %+v", entries)
		}
	})
}

// Layer 4: Golden tool-schema parity test against operations.spec.json (OperationSpec v1).
func TestLayer4OperationSpecGolden(t *testing.T) {
	t.Parallel()
	specPath := filepath.Join(repoRoot(t), "operations.spec.json")
	srv := NewServer(ServerOptions{CWD: t.TempDir()})
	want := buildOperationSpec(t, srv)

	if os.Getenv("UPDATE_OPERATIONS_SPEC") == "1" {
		raw, err := json.MarshalIndent(want, "", "  ")
		if err != nil {
			t.Fatalf("marshal operations.spec.json: %v", err)
		}
		raw = append(raw, '\n')
		if err := os.WriteFile(specPath, raw, 0o644); err != nil {
			t.Fatalf("write %s: %v", specPath, err)
		}
	}

	data, err := os.ReadFile(specPath)
	if err != nil {
		t.Fatalf("read %s: %v (run UPDATE_OPERATIONS_SPEC=1 go test ./internal/mcp -run TestLayer4OperationSpecGolden)", specPath, err)
	}
	var got OperationSpecDocument
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("parse %s: %v", specPath, err)
	}

	// Validate OperationSpec v1 schema invariants strictly.
	if got.SpecVersion != "1.0.0" {
		t.Errorf("specVersion=%q, want 1.0.0", got.SpecVersion)
	}
	if !reServiceName.MatchString(got.Service.Name) {
		t.Errorf("service.name %q fails pattern", got.Service.Name)
	}
	if !reToolPrefix.MatchString(got.Service.ToolPrefix) {
		t.Errorf("service.toolPrefix %q fails pattern", got.Service.ToolPrefix)
	}
	if got.Service.Version != version.Version {
		t.Errorf("service.version=%q, want %q", got.Service.Version, version.Version)
	}
	if len(got.Operations) == 0 {
		t.Fatal("operations.spec.json has no operations")
	}

	seenIDs := make(map[string]bool, len(got.Operations))
	seenNames := make(map[string]bool, len(got.Operations))
	gotByName := make(map[string]OperationSpec, len(got.Operations))
	for _, op := range got.Operations {
		if !reOpID.MatchString(op.ID) {
			t.Errorf("operation id %q fails pattern", op.ID)
		}
		if seenIDs[op.ID] {
			t.Errorf("duplicate operation id %q", op.ID)
		}
		seenIDs[op.ID] = true

		if len(op.CLI.Path) == 0 {
			t.Errorf("operation %q has empty cli.path", op.ID)
		}
		for _, seg := range op.CLI.Path {
			if !reCLIPathSeg.MatchString(seg) {
				t.Errorf("operation %q cli.path segment %q fails pattern", op.ID, seg)
			}
		}

		if !reMCPName.MatchString(op.MCP.Name) {
			t.Errorf("operation %q mcp.name %q fails pattern", op.ID, op.MCP.Name)
		}
		if seenNames[op.MCP.Name] {
			t.Errorf("duplicate mcp.name %q", op.MCP.Name)
		}
		seenNames[op.MCP.Name] = true

		if strings.TrimSpace(op.MCP.Title) == "" || strings.TrimSpace(op.MCP.Description) == "" {
			t.Errorf("operation %q requires non-empty mcp.title and mcp.description", op.ID)
		}
		switch op.Policy.Access {
		case "read", "write", "destructive":
		default:
			t.Errorf("operation %q invalid policy.access %q", op.ID, op.Policy.Access)
		}
		if op.InputSchema == nil || op.OutputSchema == nil {
			t.Errorf("operation %q requires non-nil inputSchema and outputSchema", op.ID)
		}
		gotByName[op.MCP.Name] = op
	}

	// Verify 1-for-1 golden parity with live Go MCP registry.
	if len(got.Operations) != len(want.Operations) {
		t.Fatalf("operations.spec.json count=%d, live MCP registry count=%d", len(got.Operations), len(want.Operations))
	}
	for _, wantOp := range want.Operations {
		gotOp, ok := gotByName[wantOp.MCP.Name]
		if !ok {
			t.Errorf("live MCP tool %q missing from operations.spec.json", wantOp.MCP.Name)
			continue
		}
		if gotOp.MCP.Description != wantOp.MCP.Description {
			t.Errorf("tool %q description drift in operations.spec.json", wantOp.MCP.Name)
		}
		if gotOp.Policy != wantOp.Policy {
			t.Errorf("tool %q policy drift: got %+v, want %+v", wantOp.MCP.Name, gotOp.Policy, wantOp.Policy)
		}
		if !reflect.DeepEqual(gotOp.InputSchema, wantOp.InputSchema) {
			t.Errorf("tool %q inputSchema drift in operations.spec.json", wantOp.MCP.Name)
		}
	}
}

// Layer 5: Real compiled `agent-bus mcp` binary smoke test (initialize -> tools/list -> call -> clean EOF).
func TestLayer5CompiledBinarySmoke(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping compiled binary smoke test in -short mode")
	}

	root := repoRoot(t)
	binPath := filepath.Join(t.TempDir(), "agent-bus")
	if runtime.GOOS == "windows" {
		binPath += ".exe"
	}

	buildCmd := exec.Command("go", "build", "-o", binPath, "./cmd/agent-bus")
	buildCmd.Dir = root
	if out, err := buildCmd.CombinedOutput(); err != nil {
		t.Fatalf("go build ./cmd/agent-bus failed: %v\n%s", err, string(out))
	}

	runSmoke := func(extraEnv []string, requests []map[string]any) []map[string]any {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()

		home := t.TempDir()
		cmd := exec.CommandContext(ctx, binPath, "mcp")
		cmd.Dir = home
		cmd.Env = append(os.Environ(), "HOME="+home, "AGENT_BUS_NO_PROJECT_CONFIG=1")
		cmd.Env = append(cmd.Env, extraEnv...)

		var stdinBuf bytes.Buffer
		for _, r := range requests {
			b, err := json.Marshal(r)
			if err != nil {
				t.Fatalf("marshal req: %v", err)
			}
			stdinBuf.Write(b)
			stdinBuf.WriteByte('\n')
		}
		cmd.Stdin = &stdinBuf

		var stdoutBuf, stderrBuf bytes.Buffer
		cmd.Stdout = &stdoutBuf
		cmd.Stderr = &stderrBuf

		if err := cmd.Run(); err != nil {
			t.Fatalf("agent-bus mcp exited with error: %v\nstderr:\n%s\nstdout:\n%s", err, stderrBuf.String(), stdoutBuf.String())
		}

		var responses []map[string]any
		sc := bufio.NewScanner(&stdoutBuf)
		sc.Buffer(make([]byte, 4096), MaxFrameBytes)
		for sc.Scan() {
			line := bytes.TrimSpace(sc.Bytes())
			if len(line) == 0 {
				continue
			}
			var m map[string]any
			if err := json.Unmarshal(line, &m); err != nil {
				t.Fatalf("unmarshal stdout JSON-RPC frame: %v (line=%q)", err, string(line))
			}
			responses = append(responses, m)
		}
		if err := sc.Err(); err != nil {
			t.Fatalf("scan stdout: %v", err)
		}
		return responses
	}

	// Smoke 1: initialize -> tools/list -> version -> clean EOF
	resps := runSmoke(nil, []map[string]any{
		{
			"jsonrpc": "2.0",
			"id":      1,
			"method":  "initialize",
			"params":  map[string]any{"protocolVersion": "2025-11-25"},
		},
		{
			"jsonrpc": "2.0",
			"id":      2,
			"method":  "tools/list",
			"params":  map[string]any{},
		},
		{
			"jsonrpc": "2.0",
			"id":      3,
			"method":  "tools/call",
			"params":  map[string]any{"name": "version", "arguments": map[string]any{}},
		},
	})
	if len(resps) != 3 {
		t.Fatalf("expected 3 responses from compiled binary, got %d", len(resps))
	}
	byID := make(map[int]map[string]any, len(resps))
	for _, r := range resps {
		if idf, ok := r["id"].(float64); ok {
			byID[int(idf)] = r
		}
	}
	initRes, _ := byID[1]["result"].(map[string]any)
	srvInfo, _ := initRes["serverInfo"].(map[string]any)
	if srvInfo["name"] != "agent-bus" {
		t.Fatalf("compiled binary serverInfo.name=%v, want agent-bus", srvInfo["name"])
	}
	listRes, _ := byID[2]["result"].(map[string]any)
	tools, _ := listRes["tools"].([]any)
	if len(tools) == 0 {
		t.Fatal("compiled binary returned 0 tools")
	}
	verRes, _ := byID[3]["result"].(map[string]any)
	if verRes["isError"] == true {
		t.Fatalf("compiled binary version call failed: %+v", verRes)
	}

	// Smoke 2: AGENT_BUS_READ_ONLY=true blocks write tools on compiled binary
	roResps := runSmoke([]string{EnvReadOnly + "=true"}, []map[string]any{
		{
			"jsonrpc": "2.0",
			"id":      10,
			"method":  "tools/call",
			"params":  map[string]any{"name": "send", "arguments": map[string]any{"to": "peer", "marker": "info", "subject": "blocked"}},
		},
	})
	if len(roResps) != 1 {
		t.Fatalf("expected 1 read-only response, got %d", len(roResps))
	}
	roRes, _ := roResps[0]["result"].(map[string]any)
	if roRes["isError"] != true {
		t.Fatalf("expected compiled binary to block send under %s=true, got %+v", EnvReadOnly, roRes)
	}
}
