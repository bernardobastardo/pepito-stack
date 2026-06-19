#!/usr/bin/env python3
"""Hermes-style loader and native workspace verification suite."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parent
REPO_ROOT = PLUGIN_DIR.parents[1]
PACKAGE_NAME = "hermes_coding_workspaces_test_plugin"
TASK_ORCH_PACKAGE = "hermes_task_orchestrator_test_plugin"


class FakeContext:
    def __init__(self) -> None:
        self.tools = []

    def register_tool(self, **kwargs):
        self.tools.append(kwargs)


def load_package(package_name: str, init_path: Path):
    spec = importlib.util.spec_from_file_location(package_name, init_path, submodule_search_locations=[str(init_path.parent)])
    if spec is None or spec.loader is None:
        raise RuntimeError(f"could not create import spec for {init_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[package_name] = module
    spec.loader.exec_module(module)
    return module


def load_plugin():
    return load_package(PACKAGE_NAME, PLUGIN_DIR / "__init__.py")


def load_task_orchestrator():
    init_path = REPO_ROOT / "hermes-plugins" / "hermes-task-orchestrator" / "__init__.py"
    if not init_path.exists():
        return None
    return load_package(TASK_ORCH_PACKAGE, init_path)


def load_dashboard_plugin_api():
    return load_package(f"{PACKAGE_NAME}_dashboard_api", PLUGIN_DIR / "dashboard" / "plugin_api.py")


def run(cmd: list[str], cwd: Path | None = None) -> None:
    completed = subprocess.run(cmd, cwd=str(cwd) if cwd else None, text=True, capture_output=True, check=False)
    if completed.returncode != 0:
        raise RuntimeError(f"command failed {cmd}: {completed.stdout}\n{completed.stderr}")


def make_repo(root: Path, name: str = "repo", *, project_name: str = "demo-repo", project_key: str | None = "demo", runtime_harness: str | None = None) -> Path:
    repo = root / name
    repo.mkdir(parents=True)
    run(["git", "init", "-b", "main"], repo)
    key_line = f"key = '{project_key}'\n" if project_key is not None else ""
    runtime_line = f"harness = '{runtime_harness}'\n" if runtime_harness is not None else ""
    (repo / "pepito.toml").write_text(f"[project]\nname = '{project_name}'\n{key_line}\n[runtime]\nmethod = 'auto'\n{runtime_line}[workspace]\ndefault_branch = 'main'\n", encoding="utf8")
    (repo / "README.md").write_text("demo\n", encoding="utf8")
    run(["git", "add", "."], repo)
    run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "init"], repo)
    return repo


def make_settings(path: Path, key: str, settings: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"vstack": {"extensionManager": {"config": {key: settings}}}}), encoding="utf8")


def make_fake_bridge(path: Path) -> Path:
    bridge = path / "bin" / "pi-bridge"
    bridge.parent.mkdir(parents=True, exist_ok=True)
    bridge.write_text(
        "#!/usr/bin/env sh\n"
        "if [ \"$1\" = list ]; then\n"
        "  printf '[{\"pid\":777,\"cwd\":\"%s\",\"alive\":true,\"socketExists\":true,\"stale\":false}]\\n' \"$PI_FAKE_BRIDGE_CWD\"\n"
        "elif [ \"$1\" = request ]; then\n"
        "  cat >/dev/null\n"
        "  echo corr-test-1\n"
        "else\n"
        "  echo unsupported >&2\n"
        "  exit 2\n"
        "fi\n",
        encoding="utf8",
    )
    bridge.chmod(bridge.stat().st_mode | stat.S_IXUSR)
    return bridge


def main() -> None:
    module = load_plugin()
    ctx = FakeContext()
    module.register(ctx)

    names = [tool["name"] for tool in ctx.tools]
    legacy_tools = {
        "pi_workspace_config_get",
        "pi_workspace_config_set",
        "pi_workspace_config_validate",
        "pi_workspace_create",
        "pi_workspace_list",
        "pi_workspace_state",
        "pi_workspace_send",
        "pi_workspace_steer",
        "pi_workspace_follow_up",
        "pi_workspace_abort",
        "pi_workspace_history",
        "pi_workspace_result",
        "pi_workspace_stop",
        "pi_workspace_clean",
        "pi_workspace_dashboard_list",
        "pi_workspace_dashboard_detail",
        "pi_workspace_dashboard_refresh",
        "pi_workspace_dashboard_capabilities",
        "pi_workspace_dashboard_action",
    }
    canonical_tools = {name.replace("pi_workspace", "coding_workspace", 1) for name in legacy_tools}
    expected = canonical_tools | legacy_tools
    missing = sorted(expected - set(names))
    if missing:
        raise AssertionError(f"missing tools: {missing}")
    toolsets = {tool["name"]: tool.get("toolset") for tool in ctx.tools}
    if any(toolsets[name] != "coding_workspaces" for name in canonical_tools):
        raise AssertionError({"canonical_toolsets": {name: toolsets.get(name) for name in sorted(canonical_tools)}})
    if any(toolsets[name] != "pi_workspaces" for name in legacy_tools):
        raise AssertionError({"legacy_toolsets": {name: toolsets.get(name) for name in sorted(legacy_tools)}})

    plugin_tools = []
    plugin_yaml_name = None
    plugin_yaml_version = None
    for line in (PLUGIN_DIR / "plugin.yaml").read_text(encoding="utf8").splitlines():
        stripped = line.strip()
        if stripped.startswith("name:"):
            plugin_yaml_name = stripped.split(":", 1)[1].strip()
        if stripped.startswith("version:"):
            plugin_yaml_version = stripped.split(":", 1)[1].strip()
        if stripped.startswith("- "):
            plugin_tools.append(stripped.removeprefix("- ").strip())
    if sorted(plugin_tools) != sorted(names):
        raise AssertionError({"plugin_yaml": sorted(plugin_tools), "registered": sorted(names)})

    manifest_path = PLUGIN_DIR / "dashboard" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    assert plugin_yaml_name == "hermes-coding-workspaces", plugin_yaml_name
    assert manifest["name"] == plugin_yaml_name == "hermes-coding-workspaces", manifest
    assert manifest["label"] == "Coding Workspaces", manifest
    assert manifest["entry"] == "dist/index.js", manifest
    assert manifest["api"] == "plugin_api.py", manifest
    assert manifest["tab"]["path"] == "/coding-workspaces", manifest
    assert manifest["version"] == plugin_yaml_version, manifest
    bundle_path = PLUGIN_DIR / "dashboard" / "dist" / "index.js"
    bundle = bundle_path.read_text(encoding="utf8")
    assert "window.__HERMES_PLUGINS__.register(\"hermes-coding-workspaces\"" in bundle, bundle[:500]
    assert "CONFIG_DEFAULTS" not in bundle and "validateEditableConfig" not in bundle, "dashboard must not own config defaults or canonical validation"
    assert "backend-provided fields" in bundle, "dashboard config editor should be driven by backend metadata"
    for route in ("/api/plugins/hermes-coding-workspaces", "/status", "/config", "/config/validate", "/actions/"):
        assert route in bundle, route
    node_smoke = subprocess.run(
        [
            "node",
            "-e",
            """
const fs = require('fs');
const vm = require('vm');
let registered = null;
let renderStates = [];
let stateIndex = 0;
const stateUpdates = [];
const fetchCalls = [];
function createElement(type, props, ...children) {
  if (typeof type === 'function') return type(Object.assign({}, props || {}, { children }));
  return { type, props: props || {}, children };
}
function useState(initial) {
  const index = stateIndex;
  const value = stateIndex < renderStates.length ? renderStates[stateIndex] : initial;
  stateIndex += 1;
  return [value, (next) => { stateUpdates.push({ index, next }); }];
}
function flatten(node, out = []) {
  if (node == null || node === false) return out;
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out; }
  if (Array.isArray(node)) { node.forEach((child) => flatten(child, out)); return out; }
  out.push(node);
  flatten(node.children || [], out);
  return out;
}
function textOf(node) { return flatten(node, []).filter((item) => typeof item === 'string').join(' '); }
function buttons(node) { return flatten(node, []).filter((item) => item && item.type === 'button'); }
function detailsNodes(node) { return flatten(node, []).filter((item) => item && item.type === 'details'); }
const fixtureData = {
  items: [{
    taskRef: 't1', state: 'waiting', sessionState: 'active', taskState: 'waiting', workspacePath: '/tmp/ws/t1', stateReason: 'waiting for input', lastMessage: 'send: hello prompt', degraded: true,
    diagnostics: [{ message: 'Herdr pane unavailable' }], herdrPaneId: 'pane-1', transport: 'herdr', transportStatus: 'live', harness: { id: 'opencode', label: 'OpenCode' }, primarySendAction: 'send', visibleActions: ['send', 'inspect', 'refresh', 'open', 'stop', 'clean'],
    actions: {
      inspect: { available: true },
      refresh: { available: true },
      open: { available: true },
      stop: { available: true },
      send: { available: true, transport: 'herdr', degraded: false },
      'follow-up': { available: true, transport: 'herdr', degraded: false },
      steer: { available: false, transport: 'herdr', reason: 'steer unavailable' },
      attach: { available: true, reason: 'recorded Herdr pane' },
      abort: { available: false, reason: 'semantic abort unsupported' }
    }
  }],
  counts: { waiting: 1 },
  config: { workspaceRoot: '/tmp/ws', projectRoots: ['/tmp/project'], maxDiscoveryDepth: 2, runtimeSelection: 'herdr', harness: { id: 'opencode', label: 'OpenCode', command: 'opencode' }, herdr: { enabled: true, bin: 'herdr', require: true }, dashboard: { maxItems: 1 } },
  configDiagnostics: []
};
const editorFixture = {
  defaults: fixtureData.config,
  sections: [{
    title: 'Workspace',
    description: 'Core workspace and launch behavior.',
    defaultOpen: false,
    fields: [
      { path: 'workspaceRoot', label: 'Workspace root', control: 'text', placeholder: '~/pepito/workspaces' },
      { path: 'projectRoots', label: 'Project roots', control: 'textarea', rows: 5, placeholder: '/home/you/projects\\n/home/you/other-projects', help: 'One root per line.' }
    ]
  }, {
    title: 'Herdr communication',
    defaultOpen: false,
    fields: [
      { path: 'herdr.enabled', label: 'Herdr enabled', control: 'checkbox' }
    ]
  }, {
    title: 'Legacy compatibility',
    advanced: true,
    defaultOpen: false,
    fields: [
      { path: 'compatibility.readLegacyMetadata', label: 'Read legacy metadata', control: 'checkbox' }
    ]
  }]
};
const sandbox = {
  URLSearchParams, Promise, Object, Array, String, Boolean, JSON,
  window: {
    __HERMES_PLUGIN_SDK__: {
      React: { createElement, useEffect: () => {}, useMemo: (fn) => fn(), useState },
      hooks: { useEffect: () => {}, useMemo: (fn) => fn(), useState },
      components: {},
      fetchJSON: async (url, options) => { fetchCalls.push({ url, options }); return { success: true, data: fixtureData }; }
    },
    __HERMES_PLUGINS__: { register: (name, component) => { registered = { name, componentType: typeof component, component }; } }
  }
};
(async () => {
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), sandbox, { filename: process.argv[1] });
  if (!registered || registered.name !== 'hermes-coding-workspaces' || registered.componentType !== 'function') throw new Error(JSON.stringify(registered));
  renderStates = [fixtureData, fixtureData.config, editorFixture, [], false, '', 'project', '/tmp/project', '/tmp/project/.pi/settings.json', { t1: 'hello prompt' }];
  stateIndex = 0;
  const tree = registered.component();
  const renderedText = textOf(tree);
  if (!renderedText.includes('Herdr communication')) throw new Error(`Herdr summary should render ${renderedText}`);
  if (renderedText.includes('runtime tool=pi-bridge') || renderedText.includes('Bridge client command override') || renderedText.includes('custom-bridge') || renderedText.includes('override:') || renderedText.includes('requires active tmux')) throw new Error(`stale canonical dashboard copy should not render ${renderedText}`);
  for (const expected of ['Last:', 'send: hello prompt', 'waiting for input', 'Send', 'Detail', 'Refresh', 'Open', 'Stop', 'Workspace root', 'Project roots', 'Advanced settings', 'Legacy compatibility', 'Sanitized JSON payload preview']) {
    if (!renderedText.includes(expected)) throw new Error(`missing rendered text: ${expected}\n${renderedText}`);
  }
  for (const missing of ['follow-up', 'steer', 'attach', 'abort (unavailable)', 'semantic abort unsupported', 'transport: herdr / live', 'Herdr target: pane-1']) {
    if (renderedText.includes(missing)) throw new Error(`stale or hidden text should not render: ${missing}\n${renderedText}`);
  }
  const sectionDetails = detailsNodes(tree);
  const workspaceDetails = sectionDetails.find((node) => textOf(node).includes('Workspace'));
  if (!workspaceDetails) throw new Error('workspace config section should render as details');
  if (Object.prototype.hasOwnProperty.call(workspaceDetails.props, 'open')) throw new Error('workspace config section should be uncontrolled and must not render an open prop');
  if (Object.prototype.hasOwnProperty.call(workspaceDetails.props, 'defaultOpen')) throw new Error('collapsed workspace config section should omit defaultOpen');
  if (!sectionDetails.some((node) => textOf(node).includes('Advanced settings') && node.props.open !== true)) throw new Error('advanced settings wrapper should be collapsible and collapsed by default');
  const promptInput = flatten(tree, []).find((item) => item && item.type === 'input' && item.props.placeholder === 'Prompt for send');
  if (!promptInput) throw new Error('missing prompt action input');
  const rootsTextarea = flatten(tree, []).find((item) => item && item.type === 'textarea' && item.props.placeholder === '/home/you/projects\\n/home/you/other-projects');
  if (!rootsTextarea || rootsTextarea.props.value !== '/tmp/project' || rootsTextarea.props.rows !== 5) throw new Error(`bad project roots textarea ${JSON.stringify(rootsTextarea)}`);
  rootsTextarea.props.onChange({ target: { value: '/tmp/project\\n/tmp/other-project\\n' } });
  const rootsUpdate = stateUpdates.find((update) => update.index === 1 && update.next && update.next.projectRoots === '/tmp/project\\n/tmp/other-project\\n');
  if (!rootsUpdate) throw new Error(`project roots textarea did not preserve multiline draft ${JSON.stringify(stateUpdates)}`);
  const allButtons = buttons(tree);
  const sendButton = allButtons.find((button) => textOf(button) === 'Send');
  if (!sendButton || sendButton.props.disabled === true) throw new Error(`bad send button ${JSON.stringify(sendButton)}`);
  const openButton = allButtons.find((button) => textOf(button) === 'Open');
  if (!openButton || openButton.props.disabled === true) throw new Error(`bad open button ${JSON.stringify(openButton)}`);
  const stopButton = allButtons.find((button) => textOf(button) === 'Stop');
  if (!stopButton || stopButton.props.disabled === true) throw new Error(`bad stop button ${JSON.stringify(stopButton)}`);
  const detailButton = allButtons.find((button) => textOf(button) === 'Detail');
  if (!detailButton || detailButton.props.disabled === true) throw new Error(`bad detail button ${JSON.stringify(detailButton)}`);
  const refreshButton = allButtons.find((button) => textOf(button) === 'Refresh');
  if (!refreshButton || refreshButton.props.disabled === true) throw new Error(`bad refresh button ${JSON.stringify(refreshButton)}`);
  const hiddenFollowUp = allButtons.find((button) => textOf(button) === 'follow-up');
  if (hiddenFollowUp) throw new Error(`follow-up button should be hidden ${JSON.stringify(hiddenFollowUp)}`);
  const hiddenSteer = allButtons.find((button) => textOf(button).includes('steer'));
  if (hiddenSteer) throw new Error(`steer button should be hidden ${JSON.stringify(hiddenSteer)}`);
  const hiddenAttach = allButtons.find((button) => textOf(button).includes('attach'));
  if (hiddenAttach) throw new Error(`attach button should be hidden ${JSON.stringify(hiddenAttach)}`);
  await sendButton.props.onClick();
  await Promise.resolve();
  const actionCall = fetchCalls.find((call) => call.url === '/api/plugins/hermes-coding-workspaces/actions/t1/send');
  if (!actionCall) throw new Error(`missing send action call ${JSON.stringify(fetchCalls)}`);
  const body = JSON.parse(actionCall.options.body);
  if (body.prompt !== 'hello prompt' || body.scope !== 'project' || body.cwd !== '/tmp/project') throw new Error(`missing payload in action body ${JSON.stringify(body)}`);
  const saveButton = allButtons.find((button) => textOf(button) === 'Save');
  if (!saveButton || saveButton.props.disabled === true) throw new Error(`bad save button ${JSON.stringify(saveButton)}`);
  await saveButton.props.onClick();
  await Promise.resolve();
  await Promise.resolve();
  const saveCall = fetchCalls.find((call) => call.url === '/api/plugins/hermes-coding-workspaces/config' && call.options && call.options.method === 'POST');
  if (!saveCall) throw new Error(`missing config save call ${JSON.stringify(fetchCalls)}`);
  const saveBody = JSON.parse(saveCall.options.body);
  if (saveBody.config && saveBody.config.bridge && Object.prototype.hasOwnProperty.call(saveBody.config.bridge, 'bin')) throw new Error(`bridge.bin should never be saved from dashboard ${JSON.stringify(saveBody)}`);
})().catch((err) => { console.error(err && err.stack || err); process.exit(1); });
""",
            str(bundle_path),
        ],
        text=True,
        capture_output=True,
        check=False,
    )
    assert node_smoke.returncode == 0, node_smoke.stderr or node_smoke.stdout
    dashboard_plugin_api = load_dashboard_plugin_api()
    assert hasattr(dashboard_plugin_api, "router"), dashboard_plugin_api
    assert dashboard_plugin_api._PACKAGE_NAME == "_hermes_coding_workspaces_dashboard_backend", dashboard_plugin_api._PACKAGE_NAME
    route_paths = {getattr(route, "path", None) for route in getattr(dashboard_plugin_api.router, "routes", [])}
    expected_routes = {"/status", "/workspaces", "/workspaces/{task_ref}", "/refresh", "/config", "/config/validate", "/actions/{task_ref}/{action}"}
    assert expected_routes <= route_paths, {"expected": sorted(expected_routes), "actual": sorted(str(path) for path in route_paths)}

    handlers = {tool["name"]: tool["handler"] for tool in ctx.tools}
    create_props = module.schemas.PI_WORKSPACE_CREATE["parameters"]["properties"]
    assert set(create_props) == {"project_key", "prompt", "harness"}, create_props
    assert module.schemas.PI_WORKSPACE_CREATE["parameters"].get("required", []) == ["project_key"], module.schemas.PI_WORKSPACE_CREATE
    for schema_name in ("PI_WORKSPACE_STATE", "PI_WORKSPACE_HISTORY", "PI_WORKSPACE_CLEAN", "PI_WORKSPACE_DASHBOARD_DETAIL", "PI_WORKSPACE_DASHBOARD_CAPABILITIES"):
        required = getattr(module.schemas, schema_name)["parameters"].get("required", [])
        assert "taskRef" not in required, (schema_name, required)
    assert "taskRef" not in module.schemas.PI_WORKSPACE_SEND["parameters"].get("required", []), module.schemas.PI_WORKSPACE_SEND
    assert "taskRef" not in module.schemas.PI_WORKSPACE_DASHBOARD_ACTION["parameters"].get("required", []), module.schemas.PI_WORKSPACE_DASHBOARD_ACTION
    old_pi_dir = os.environ.get("PI_CODING_AGENT_DIR")
    try:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            repo = make_repo(tmp)
            workspace_root = tmp / "workspaces"

            # Shared config resolution: user < project < dashboard < explicit, with legacy field diagnostics.
            legacy_key_dir = tmp / "legacy-key-pi-agent"
            os.environ["PI_CODING_AGENT_DIR"] = str(legacy_key_dir)
            make_settings(legacy_key_dir / "settings.json", "hermes-pi-workspaces", {"workspaceRoot": str(tmp / "legacy-key-root")})
            legacy_key_config = module.config.resolve_config({"cwd": str(tmp)})
            assert legacy_key_config.workspaceRoot == (tmp / "legacy-key-root").resolve(), legacy_key_config.to_dict()
            assert any(diag.get("key") == "hermes-pi-workspaces" and diag.get("compatibility") for diag in legacy_key_config.diagnostics), legacy_key_config.diagnostics

            pi_dir = tmp / "pi-agent"
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)
            make_settings(pi_dir / "settings.json", "hermes-coding-workspaces", {"workspace_root": str(tmp / "user-root"), "timeout": 5})
            project = tmp / "project"
            project.mkdir()
            make_settings(project / ".pi" / "settings.json", "hermes-coding-workspaces", {"workspaceRoot": str(tmp / "project-root"), "projectRoots": [str(tmp)]})
            resolved = module.config.resolve_config({"cwd": str(project), "dashboard_settings": {"workspaceRoot": str(tmp / "dashboard-root")}, "workspaceRoot": str(workspace_root)})
            assert resolved.workspaceRoot == workspace_root.resolve(), resolved.to_dict()
            assert any(diag.get("compatibility") for diag in resolved.diagnostics), resolved.diagnostics
            precedence_dir = tmp / "precedence-pi-agent"
            os.environ["PI_CODING_AGENT_DIR"] = str(precedence_dir)
            precedence_settings = {
                "hermesPiWorkspaces": {"workspaceRoot": str(tmp / "top-level-root"), "dashboard": {"maxItems": 3, "refreshRuntime": False}},
                "vstack": {"extensionManager": {"config": {"hermes-coding-workspaces": {"workspaceRoot": str(tmp / "canonical-root"), "workspace_root": str(tmp / "alias-root"), "dashboard": {"maxItems": 13}, "workspaceDashboardMaxItems": 7}}}},
            }
            (precedence_dir / "settings.json").parent.mkdir(parents=True, exist_ok=True)
            (precedence_dir / "settings.json").write_text(json.dumps(precedence_settings), encoding="utf8")
            precedence = module.config.resolve_config({"cwd": str(tmp)})
            assert precedence.workspaceRoot == (tmp / "canonical-root").resolve(), precedence.to_dict()
            assert precedence.dashboard.maxItems == 13, precedence.to_dict()
            assert precedence.dashboard.refreshRuntime is False, precedence.to_dict()
            assert any(diag.get("key") == "workspace_root" and diag.get("compatibility") for diag in precedence.diagnostics), precedence.diagnostics
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)
            historical = module.config.resolve_config(
                {
                    "workspaceBridgeEnabled": False,
                    "workspaceBridgeBin": "legacy-bridge",
                    "workspaceBridgeDiscoveryTimeoutMs": 3210,
                    "workspaceDashboardMaxItems": 7,
                    "workspaceDashboardRefreshIntervalMs": 1234,
                    "workspaceDashboardRefreshTmux": False,
                    "workspaceDashboardShowEmpty": False,
                }
            )
            assert historical.bridge.enabled is False, historical.to_dict()
            assert not hasattr(historical.bridge, "bin"), historical.to_dict()
            assert historical.bridge.discoveryTimeoutMs == 3210, historical.to_dict()
            assert historical.dashboard.maxItems == 7, historical.to_dict()
            assert historical.dashboard.refreshIntervalMs == 1234, historical.to_dict()
            assert historical.dashboard.refreshRuntime is False, historical.to_dict()
            assert historical.dashboard.showInactive is False, historical.to_dict()
            assert any(diag.get("key") == "workspaceBridgeEnabled" and diag.get("compatibility") for diag in historical.diagnostics), historical.diagnostics
            assert module.config.resolve_config({"timeout": 5}).commandTimeoutMs == 5000
            assert module.config.resolve_config({"commandTimeoutMs": 1000}).commandTimeoutMs == 1000
            bad_settings_dir = tmp / "bad-pi-agent"
            os.environ["PI_CODING_AGENT_DIR"] = str(bad_settings_dir)
            (bad_settings_dir / "settings.json").parent.mkdir(parents=True, exist_ok=True)
            (bad_settings_dir / "settings.json").write_text("{not json", encoding="utf8")
            bad_config = module.config.resolve_config({"workspaceRoot": str(workspace_root)})
            assert any("failed to read settings file" in str(diag.get("message")) for diag in bad_config.diagnostics), bad_config.diagnostics
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)
            try:
                module.config.resolve_config({"projectRoots": [str(tmp / "missing")]}, require_project_roots=True)
            except ValueError:
                pass
            else:
                raise AssertionError("invalid project root should fail validation")

            discovery_root = tmp / "discovery"
            discovery_root.mkdir()
            case_repo = make_repo(discovery_root, "case-repo", project_name="Case Project", project_key="CaseKey")
            name_repo = make_repo(discovery_root, "name-repo", project_name="Friendly Name", project_key="other-key")
            ambiguous_one = make_repo(discovery_root, "ambiguous-one", project_name="Shared Name", project_key="one-key")
            ambiguous_two = make_repo(discovery_root, "ambiguous-two", project_name="Shared Name", project_key="two-key")
            case_matches = module.workspace_manager.discover_repos([discovery_root], module.workspace_manager.normalize_project_key("casekey"), 2)
            assert [repo.source_realpath for repo in case_matches] == [case_repo.resolve()] and case_matches[0].declared_project_key == "casekey", case_matches
            name_matches = module.workspace_manager.discover_repos([discovery_root], module.workspace_manager.normalize_project_key("friendly-name"), 2)
            assert [repo.source_realpath for repo in name_matches] == [name_repo.resolve()] and name_matches[0].project_name_key == "friendly-name", name_matches
            try:
                module.workspace_manager.discover_repos([discovery_root], module.workspace_manager.normalize_project_key("shared-name"), 2)
            except module.workspace_manager.WorkspaceValidationError as exc:
                assert "ambiguous project name fallback" in str(exc), exc
            else:
                raise AssertionError("ambiguous project name fallback should fail")

            seq_settings_dir = tmp / "sequential-create-pi-agent"
            seq_workspace_root = tmp / "sequential-create-workspaces"
            os.environ["PI_CODING_AGENT_DIR"] = str(seq_settings_dir)
            make_settings(seq_settings_dir / "settings.json", "hermes-coding-workspaces", {"workspaceRoot": str(seq_workspace_root), "projectRoots": [str(discovery_root)]})
            first_sequence = json.loads(handlers["pi_workspace_create"]({"project_key": "casekey", "prompt": "first sequence", "dryRun": True}))
            second_sequence = json.loads(handlers["pi_workspace_create"]({"project_key": "casekey", "prompt": "second sequence", "dryRun": True}))
            assert first_sequence["success"] is True and second_sequence["success"] is True, (first_sequence, second_sequence)
            assert first_sequence["data"]["taskRef"] == "CASEKEY-L-0001", first_sequence
            assert second_sequence["data"]["taskRef"] == "CASEKEY-L-0002", second_sequence
            assert first_sequence["data"]["repos"][0]["sourceRealpath"] == str(case_repo.resolve()), first_sequence
            assert first_sequence["data"]["repos"][0]["branch"] == "CASEKEY-L-0001", first_sequence

            custom_token_settings_dir = tmp / "custom-token-create-pi-agent"
            custom_token_workspace_root = tmp / "custom-token-create-workspaces"
            os.environ["PI_CODING_AGENT_DIR"] = str(custom_token_settings_dir)
            make_settings(custom_token_settings_dir / "settings.json", "hermes-coding-workspaces", {"workspaceRoot": str(custom_token_workspace_root), "projectRoots": [str(discovery_root)], "taskIdMiddleToken": "Q"})
            custom_token_sequence = json.loads(handlers["pi_workspace_create"]({"project_key": "casekey", "prompt": "token sequence", "dryRun": True}))
            assert custom_token_sequence["success"] is True, custom_token_sequence
            assert custom_token_sequence["data"]["taskRef"] == "CASEKEY-Q-0001", custom_token_sequence
            assert custom_token_sequence["data"]["repos"][0]["branch"] == "CASEKEY-Q-0001", custom_token_sequence
            token_validate = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"taskIdMiddleToken": "Q"}}))
            assert token_validate["success"] is True and token_validate["data"]["config"]["taskIdMiddleToken"] == "Q", token_validate
            token_saved = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"workspaceRoot": str(custom_token_workspace_root), "projectRoots": [str(discovery_root)], "taskIdMiddleToken": "Q"}}))
            assert token_saved["success"] is True and token_saved["data"]["config"]["taskIdMiddleToken"] == "Q", token_saved
            token_doc = json.loads((custom_token_settings_dir / "settings.json").read_text(encoding="utf8"))
            assert token_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["taskIdMiddleToken"] == "Q", token_doc
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)

            deterministic_workspace_root = tmp / "deterministic-workspaces"
            original_run = module.workspace_manager.run
            original_which = module.workspace_manager.shutil.which
            original_config_which = module.config.shutil.which
            original_herdr_which = module.herdr_client.shutil.which
            original_herdr_run = module.herdr_client.subprocess.run
            herdr_calls = []
            launch_events = []
            try:
                def fake_which(binary):
                    if binary in {"herdr", "pi", "codex"}:
                        return f"/fake/bin/{binary}"
                    return original_which(binary)

                def fake_run(command, cwd=None, timeout=120, allow_failure=False):
                    return original_run(command, cwd=cwd, timeout=timeout, allow_failure=allow_failure)

                def fake_herdr_run(command, **kwargs):
                    if command and str(command[0]).endswith("herdr"):
                        herdr_calls.append({"command": command, "cwd": kwargs.get("cwd")})
                        launch_events.append(("herdr", command))
                        prior = [call["command"] for call in herdr_calls[:-1]]
                        workspace_exists = any(call[1:3] == ["workspace", "create"] for call in prior)
                        tab_exists = any(call[1:3] == ["tab", "create"] for call in prior)
                        agent_started = any(call[1:3] == ["agent", "start"] for call in prior)
                        if command[1:3] == ["workspace", "list"]:
                            workspaces = [{"workspace_id": "workspace-det", "label": "pepito-deterministic-case"}] if workspace_exists else []
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"workspaces": workspaces}}), "")
                        if command[1:3] == ["workspace", "get"]:
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"workspace": {"workspace_id": command[3], "label": "pepito-deterministic-case"}}}), "")
                        if command[1:3] == ["workspace", "create"]:
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"workspace": {"workspace_id": "workspace-det"}, "root_tab": {"tab_id": "tab-det", "workspace_id": "workspace-det"}, "root_pane": {"pane_id": "root-pane", "tab_id": "tab-det", "workspace_id": "workspace-det", "cwd": str(deterministic_workspace_root / "deterministic-case" / "case-repo")}}}), "")
                        if command[1:3] == ["tab", "list"]:
                            tabs = [{"tab_id": "tab-det", "workspace_id": "workspace-det", "label": "pi"}] if tab_exists else []
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"tabs": tabs}}), "")
                        if command[1:3] == ["tab", "get"]:
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"tab": {"tab_id": command[3], "workspace_id": "workspace-det", "label": "pi"}}}), "")
                        if command[1:3] == ["tab", "create"]:
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"tab": {"tab_id": "tab-det"}, "root_pane": {"pane_id": "root-pane"}}}), "")
                        if command[1:3] == ["pane", "list"]:
                            panes = [{"pane_id": "pane-det", "tab_id": "tab-det", "workspace_id": "workspace-det", "agent_status": "idle", "cwd": str(deterministic_workspace_root / "deterministic-case" / "case-repo")}] if agent_started else []
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"panes": panes}}), "")
                        if command[1:3] == ["pane", "get"]:
                            if agent_started:
                                return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"pane": {"pane_id": command[3], "tab_id": "tab-det", "workspace_id": "workspace-det", "agent_status": "idle", "cwd": str(deterministic_workspace_root / "deterministic-case" / "case-repo")}}}), "")
                            return subprocess.CompletedProcess(command, 1, "", "not found")
                        if command[1:3] == ["agent", "start"]:
                            return subprocess.CompletedProcess(command, 0, json.dumps({"result": {"pane": {"pane_id": "pane-det", "tab_id": "tab-det", "workspace_id": "workspace-det"}, "agent": {"name": command[3]}}}), "")
                        if command[1:3] == ["pane", "send-text"]:
                            return subprocess.CompletedProcess(command, 0, "", "")
                        if command[1:3] == ["pane", "send-keys"]:
                            return subprocess.CompletedProcess(command, 0, "corr-herdr", "")
                        if command[1:3] == ["pane", "send-text"]:
                            return subprocess.CompletedProcess(command, 0, "", "")
                    return original_herdr_run(command, **kwargs)

                module.workspace_manager.shutil.which = fake_which
                module.config.shutil.which = fake_which
                module.herdr_client.shutil.which = fake_which
                module.workspace_manager.run = fake_run
                module.herdr_client.subprocess.run = fake_herdr_run
                deterministic_create = json.loads(
                    handlers["pi_workspace_create"](
                        {
                            "taskRef": "deterministic-case",
                            "projectKey": "casekey",
                            "projectRoots": [str(discovery_root)],
                            "workspaceRoot": str(deterministic_workspace_root),
                            "maxDiscoveryDepth": 2,
                            "runtimeSelection": "herdr",
                            "prompt": "deterministic launch",
                        }
                    )
                )
                deterministic_reuse = json.loads(
                    handlers["pi_workspace_create"](
                        {
                            "taskRef": "deterministic-case",
                            "projectKey": "casekey",
                            "projectRoots": [str(discovery_root)],
                            "workspaceRoot": str(deterministic_workspace_root),
                            "maxDiscoveryDepth": 2,
                            "runtimeSelection": "herdr",
                            "prompt": "deterministic reuse",
                        }
                    )
                )
                deterministic_open = json.loads(
                    handlers["pi_workspace_dashboard_action"](
                        {
                            "taskRef": "deterministic-case",
                            "workspaceRoot": str(deterministic_workspace_root),
                            "action": "open",
                            "prompt": "deterministic open",
                        }
                    )
                )
                deterministic_state = json.loads(handlers["pi_workspace_state"]({"taskRef": "deterministic-case", "workspaceRoot": str(deterministic_workspace_root)}))
                deterministic_dashboard = json.loads(handlers["pi_workspace_dashboard_list"]({"workspaceRoot": str(deterministic_workspace_root)}))
            finally:
                module.workspace_manager.run = original_run
                module.workspace_manager.shutil.which = original_which
                module.config.shutil.which = original_config_which
                module.herdr_client.shutil.which = original_herdr_which
                module.herdr_client.subprocess.run = original_herdr_run
            assert deterministic_create["success"] is True, deterministic_create
            assert deterministic_create["data"]["projectResolution"]["match"] == "key", deterministic_create
            assert deterministic_create["data"]["repos"][0]["sourceRealpath"] == str(case_repo.resolve()), deterministic_create
            assert deterministic_create["data"]["herdr"]["available"] is True, deterministic_create
            assert deterministic_create["data"]["herdr"]["paneId"] == "pane-det", deterministic_create
            assert deterministic_create["data"]["harness"]["id"] == "pi", deterministic_create
            assert deterministic_create["data"]["herdr"]["launch"]["agentName"] == "deterministic-case-pi", deterministic_create
            assert sum(1 for call in herdr_calls if call["command"][1:3] == ["workspace", "create"]) == 1, herdr_calls
            assert sum(1 for call in herdr_calls if call["command"][1:3] == ["tab", "create"]) == 0, herdr_calls
            assert not any(call["command"][1:3] == ["pane", "split"] for call in herdr_calls), herdr_calls
            agent_start_calls = [call for call in herdr_calls if call["command"][1:3] == ["agent", "start"]]
            assert len(agent_start_calls) == 1 and "--tab" in agent_start_calls[0]["command"] and agent_start_calls[0]["command"][agent_start_calls[0]["command"].index("--tab") + 1] == "tab-det", herdr_calls
            assert agent_start_calls[0]["command"][3] == "deterministic-case-pi", herdr_calls
            assert agent_start_calls[0]["command"][-3:] == ["--", "pi", "deterministic launch"], herdr_calls
            assert deterministic_reuse["success"] is True and deterministic_reuse["data"].get("reused") is True, deterministic_reuse
            assert deterministic_open["success"] is True and deterministic_open["data"]["action"] == "open", deterministic_open
            assert deterministic_state["success"] is True and deterministic_dashboard["success"] is True, (deterministic_state, deterministic_dashboard)
            pane_send_text_calls = [call for call in herdr_calls if call["command"][1:3] == ["pane", "send-text"]]
            pane_send_keys_calls = [call for call in herdr_calls if call["command"][1:3] == ["pane", "send-keys"]]
            assert [call["command"][-1] for call in pane_send_text_calls] == ["deterministic reuse", "deterministic open"], herdr_calls
            assert [call["command"][-1] for call in pane_send_keys_calls] == ["Return", "Return"], herdr_calls
            assert all(call["command"][3] == "pane-det" for call in pane_send_text_calls + pane_send_keys_calls), herdr_calls
            assert deterministic_create["data"]["tmux"]["prompts"][-1]["deliveryMethod"] == "argv", deterministic_create
            assert deterministic_reuse["data"]["tmux"]["prompts"][-1]["deliveryMethod"] == "herdr", deterministic_reuse
            assert "promptText" in deterministic_create["data"]["tmux"]["prompts"][-1] and "promptArtifact" not in deterministic_create["data"]["tmux"]["prompts"][-1], deterministic_create
            assert "promptArtifact" not in deterministic_reuse["data"]["tmux"]["prompts"][-1], deterministic_reuse
            assert not (deterministic_workspace_root / "deterministic-case" / ".pepito" / "prompts").exists(), deterministic_create
            print("default_herdr_harness_prompt: ok")
            print("reuse_herdr_harness_prompt: ok")
            print("open_herdr_harness_prompt: ok")

            previous_harness_dir = os.environ["PI_CODING_AGENT_DIR"]
            harness_settings_dir = tmp / "harness-settings"
            os.environ["PI_CODING_AGENT_DIR"] = str(harness_settings_dir)
            make_settings(harness_settings_dir / "settings.json", "hermes-coding-workspaces", {"workspaceRoot": str(tmp / "harness-user-root"), "harness": {"id": "codex"}})
            default_harness_repo = make_repo(tmp / "default-harness-root", name="default-harness", project_name="default-harness", project_key="default-harness")
            project_harness_repo = make_repo(tmp / "project-harness-root", name="project-harness", project_name="project-harness", project_key="project-harness", runtime_harness="pi")
            default_harness = json.loads(
                handlers["pi_workspace_create"](
                    {
                        "taskRef": "default-harness-case",
                        "repos": [str(default_harness_repo)],
                        "workspaceRoot": str(tmp / "harness-workspaces"),
                        "runtimeSelection": "herdr",
                        "prompt": "default harness",
                    }
                )
            )
            project_harness = json.loads(
                handlers["pi_workspace_create"](
                    {
                        "taskRef": "project-harness-case",
                        "repos": [str(project_harness_repo)],
                        "workspaceRoot": str(tmp / "harness-workspaces"),
                        "runtimeSelection": "herdr",
                        "prompt": "project harness",
                    }
                )
            )
            os.environ["PI_CODING_AGENT_DIR"] = previous_harness_dir
            assert default_harness["success"] is True, default_harness
            assert default_harness["data"]["harness"]["id"] == "codex", default_harness
            assert project_harness["success"] is True, project_harness
            assert project_harness["data"]["harness"]["id"] == "pi", project_harness
            assert default_harness["data"]["herdr"]["launch"]["agentName"] == "default-harness-case-codex", default_harness
            assert project_harness["data"]["herdr"]["launch"]["agentName"] == "project-harness-case-pi", project_harness
            assert default_harness["data"]["herdr"]["launch"]["commands"]["agent"][3] == "default-harness-case-codex", default_harness
            assert project_harness["data"]["herdr"]["launch"]["commands"]["agent"][3] == "project-harness-case-pi", project_harness
            assert default_harness["data"]["herdr"]["launch"]["commands"]["agent"][-3:] == ["--", "codex", "default harness"], default_harness
            assert project_harness["data"]["herdr"]["launch"]["commands"]["agent"][-2:] == ["--", "pi"], project_harness

            saved_missing_which = module.herdr_client.shutil.which
            try:
                module.herdr_client.shutil.which = lambda name: None if name == "herdr" else f"/fake/bin/{name}" if name == "pi" else saved_missing_which(name)
                herdr_missing = json.loads(
                    handlers["pi_workspace_create"](
                        {
                            "taskRef": "herdr-missing",
                            "repos": [str(case_repo)],
                            "workspaceRoot": str(tmp / "herdr-missing-workspaces"),
                            "runtimeSelection": "herdr",
                            "prompt": "no fallback",
                        }
                    )
                )
            finally:
                module.herdr_client.shutil.which = saved_missing_which
            assert herdr_missing["success"] is True, herdr_missing
            assert herdr_missing["data"]["herdr"]["available"] is False, herdr_missing
            assert "Herdr CLI not found" in "; ".join(herdr_missing["data"]["herdr"]["launch"]["diagnostics"]), herdr_missing
            assert herdr_missing["data"]["tmux"].get("runtime") == "herdr", herdr_missing
            fallback_create = json.loads(handlers["pi_workspace_create"]({"taskRef": "deterministic-name", "projectKey": "friendly-name", "projectRoots": [str(discovery_root)], "workspaceRoot": str(tmp / "fallback-workspaces"), "maxDiscoveryDepth": 2, "dryRun": True, "tmux": False, "launch_pi": False}))
            assert fallback_create["success"] is True and fallback_create["data"]["projectResolution"]["match"] == "project-name-fallback", fallback_create
            ambiguous_create = json.loads(handlers["pi_workspace_create"]({"taskRef": "deterministic-ambiguous", "projectKey": "shared-name", "projectRoots": [str(discovery_root)], "workspaceRoot": str(tmp / "ambiguous-workspaces"), "maxDiscoveryDepth": 2, "dryRun": True}))
            assert ambiguous_create["success"] is False and "ambiguous project name fallback" in ambiguous_create["error"], ambiguous_create

            valid_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"workspaceRoot": str(workspace_root), "projectRoots": [str(tmp)], "maxDiscoveryDepth": 3, "bridge": {"enabled": False}}}))
            assert valid_config["success"] is True and valid_config["data"]["valid"] is True and valid_config["data"]["scope"] == "user" and "settingsPath" in valid_config["data"], valid_config
            assert "diagnostics" not in valid_config["data"]["config"], valid_config
            custom_harness_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"harness": {"id": "noop", "command": "/bin/echo noop"}, "herdr": {"bin": "herdr", "split": "right"}}}))
            assert custom_harness_config["success"] is True and custom_harness_config["data"]["config"]["harness"]["id"] == "noop", custom_harness_config
            token_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"taskIdMiddleToken": "M"}}))
            assert token_config["success"] is True and token_config["data"]["config"]["taskIdMiddleToken"] == "M", token_config
            invalid_token_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"taskIdMiddleToken": "bad token"}}))
            assert invalid_token_config["success"] is False and "taskIdMiddleToken" in invalid_token_config["error"], invalid_token_config
            unknown_harness_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"harness": "missing-harness"}}))
            assert unknown_harness_config["success"] is False and "unknown harness" in unknown_harness_config["error"], unknown_harness_config
            invalid_config = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"workspaceRoot": str(workspace_root), "projectRoots": [str(tmp / "missing")]}}))
            assert invalid_config["success"] is False and invalid_config["data"]["valid"] is False, invalid_config
            numeric_invalid = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"maxDiscoveryDepth": -1}}))
            assert numeric_invalid["success"] is False and numeric_invalid["data"]["errors"][0]["code"] == "invalid-config" and "maxDiscoveryDepth" in numeric_invalid["error"], numeric_invalid
            timeout_zero_invalid = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"commandTimeoutMs": 0}}))
            assert timeout_zero_invalid["success"] is False and timeout_zero_invalid["data"]["errors"][0]["code"] == "invalid-config" and "commandTimeoutMs" in timeout_zero_invalid["error"], timeout_zero_invalid
            timeout_negative_invalid = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"commandTimeoutMs": -5}}))
            assert timeout_negative_invalid["success"] is False and timeout_negative_invalid["data"]["errors"][0]["code"] == "invalid-config" and "commandTimeoutMs" in timeout_negative_invalid["error"], timeout_negative_invalid
            before_invalid_numeric_write = (pi_dir / "settings.json").read_text(encoding="utf8")
            invalid_numeric_set = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"maxDiscoveryDepth": -1}}))
            assert invalid_numeric_set["success"] is False and invalid_numeric_set["data"]["errors"][0]["code"] == "invalid-config", invalid_numeric_set
            assert (pi_dir / "settings.json").read_text(encoding="utf8") == before_invalid_numeric_write
            invalid_timeout_set = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"commandTimeoutMs": 0}}))
            assert invalid_timeout_set["success"] is False and invalid_timeout_set["data"]["errors"][0]["code"] == "invalid-config", invalid_timeout_set
            assert (pi_dir / "settings.json").read_text(encoding="utf8") == before_invalid_numeric_write
            missing_scope_validate = json.loads(handlers["pi_workspace_config_validate"]({"config": {"workspaceRoot": str(workspace_root)}}))
            assert missing_scope_validate["success"] is False and missing_scope_validate["data"]["errors"][0]["field"] == "scope", missing_scope_validate
            missing_scope_set = json.loads(handlers["pi_workspace_config_set"]({"config": {"workspaceRoot": str(workspace_root)}}))
            assert missing_scope_set["success"] is False and missing_scope_set["data"]["errors"][0]["field"] == "scope", missing_scope_set
            missing_cwd_project = json.loads(handlers["pi_workspace_config_set"]({"scope": "project", "config": {"workspaceRoot": str(workspace_root)}}))
            assert missing_cwd_project["success"] is False and missing_cwd_project["data"]["errors"][0]["field"] == "cwd", missing_cwd_project
            for invalid_payload in ({"scope": "user", "config": []}, {"scope": "user", "config": {"dashboard": "bad"}}, {"scope": "user", "config": {"bridge": []}}, {"scope": "user", "config": {"fallback": "bad"}}, {"scope": "user", "config": {"notAConfigField": True}}, {"scope": "user", "config": {"dashboard": {"unknownNested": True}}}, {"scope": "user", "config": {"scope": "project"}}, {"scope": "user", "config": {"cwd": "/tmp"}}, {"scope": "user", "config": {"dryRun": True}}):
                invalid_shape = json.loads(handlers["pi_workspace_config_validate"](invalid_payload))
                assert invalid_shape["success"] is False and invalid_shape["data"]["valid"] is False and invalid_shape["data"]["errors"][0].get("field"), invalid_shape
            unknown_set = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"notAConfigField": True}}))
            assert unknown_set["success"] is False and "unknown config field" in unknown_set["error"], unknown_set
            reserved_set = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"scope": "project"}}))
            assert reserved_set["success"] is False and "unknown config field" in reserved_set["error"], reserved_set
            original_canonical = module.config_tools.config.canonical_persisted_config
            original_persist = module.config_tools.config.persist_config
            try:
                def boom_runtime(*_args, **_kwargs):
                    raise RuntimeError("surprise internal runtime error")

                def boom_value(*_args, **_kwargs):
                    raise ValueError("surprise internal value error")

                module.config_tools.config.canonical_persisted_config = boom_runtime
                try:
                    module.config_tools.config_validate({"scope": "user", "config": {}})
                except RuntimeError as exc:
                    assert "surprise internal runtime" in str(exc), exc
                else:
                    raise AssertionError("unexpected RuntimeError must propagate from config_validate")
                module.config_tools.config.canonical_persisted_config = boom_value
                try:
                    module.config_tools.config_validate({"scope": "user", "config": {}})
                except ValueError as exc:
                    assert "surprise internal value" in str(exc), exc
                else:
                    raise AssertionError("unexpected ValueError must propagate from config_validate")
                module.config_tools.config.persist_config = boom_runtime
                try:
                    module.config_tools.config_set({"scope": "user", "config": {}})
                except RuntimeError as exc:
                    assert "surprise internal runtime" in str(exc), exc
                else:
                    raise AssertionError("unexpected RuntimeError must propagate from config_set")
            finally:
                module.config_tools.config.canonical_persisted_config = original_canonical
                module.config_tools.config.persist_config = original_persist
            user_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            user_doc.setdefault("vstack", {}).setdefault("extensionManager", {}).setdefault("config", {})["unrelated-plugin"] = {"keep": True}
            user_doc["topLevelKeep"] = {"ok": True}
            (pi_dir / "settings.json").write_text(json.dumps(user_doc), encoding="utf8")
            saved_config = json.loads(
                handlers["pi_workspace_config_set"](
                    {
                        "scope": "user",
                        "workspaceRoot": str(workspace_root),
                        "projectRoots": [str(tmp)],
                        "maxDiscoveryDepth": 4,
                        "tmuxEnabled": False,
                        "launchPiDefault": False,
                        "bridge": {"enabled": False, "bin": "bridge-test", "discoveryTimeoutMs": 333},
                        "fallback": {"enabled": True, "allowTmuxSendKeys": False, "requireVerifiedCwd": True},
                        "dashboard": {"enabled": True, "showInactive": True, "refreshRuntime": False, "maxItems": 9},
                    }
                )
            )
            assert saved_config["success"] is True, saved_config
            saved_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            saved_plugin = saved_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]
            assert saved_doc["topLevelKeep"] == {"ok": True}, saved_doc
            assert saved_doc["vstack"]["extensionManager"]["config"]["unrelated-plugin"] == {"keep": True}, saved_doc
            assert saved_plugin["workspaceRoot"] == str(workspace_root.resolve()), saved_plugin
            assert saved_plugin["projectRoots"] == [str(tmp.resolve())], saved_plugin
            assert "workspace_root" not in saved_plugin and "timeout" not in saved_plugin, saved_plugin
            assert "bin" not in saved_plugin.get("bridge", {}), saved_plugin
            default_bridge_dir = tmp / "default-bridge-persist"
            default_bridge_dir.mkdir()
            default_bridge_settings = default_bridge_dir / "settings.json"
            legacy_bridge_settings = {
                "hermesPiWorkspaces": {"bridge": {"bin": "root-legacy", "enabled": True}, "workspaceBridgeBin": "root-alias"},
                "vstack": {
                    "extensionManager": {
                        "config": {
                            "hermes-coding-workspaces": {"bridge": {"bin": "pi-bridge", "enabled": True, "extensionOverride": "session-test"}, "workspaceBridgeBin": "canonical-alias"},
                        }
                    }
                },
            }
            default_bridge_settings.write_text(json.dumps(legacy_bridge_settings), encoding="utf8")
            os.environ["PI_CODING_AGENT_DIR"] = str(default_bridge_dir)
            default_bridge_saved = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"bridge": {"enabled": True, "bin": "pi-bridge"}}}))
            assert default_bridge_saved["success"] is True, default_bridge_saved
            default_bridge_doc = json.loads(default_bridge_settings.read_text(encoding="utf8"))
            assert "bin" not in default_bridge_doc.get("hermesPiWorkspaces", {}).get("bridge", {}), default_bridge_doc
            assert "workspaceBridgeBin" not in default_bridge_doc.get("hermesPiWorkspaces", {}), default_bridge_doc
            for config_key in module.config.PLUGIN_CONFIG_KEYS:
                plugin_config = default_bridge_doc["vstack"]["extensionManager"]["config"].get(config_key, {})
                assert "bin" not in plugin_config.get("bridge", {}), (config_key, default_bridge_doc)
                assert "workspaceBridgeBin" not in plugin_config, (config_key, default_bridge_doc)
            assert default_bridge_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["bridge"]["extensionOverride"] == "session-test", default_bridge_doc
            custom_bridge_ignored = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"bridge": {"bin": "custom-bridge"}}}))
            assert custom_bridge_ignored["success"] is True, custom_bridge_ignored
            custom_bridge_doc = json.loads(default_bridge_settings.read_text(encoding="utf8"))
            assert "bin" not in custom_bridge_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"].get("bridge", {}), custom_bridge_doc
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)
            pi_command_alias = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": {"piCommand": "pi-dev"}}))
            assert pi_command_alias["success"] is True and pi_command_alias["data"]["config"]["piBin"] == "pi-dev", pi_command_alias
            effective_config = json.loads(handlers["pi_workspace_config_get"]({"scope": "user", "cwd": str(tmp)}))
            assert effective_config["success"] is True, effective_config
            assert effective_config["data"]["config"]["workspaceRoot"] == str(workspace_root.resolve()), effective_config
            assert "settingsPath" in effective_config["data"] and effective_config["data"]["diagnostics"], effective_config
            assert effective_config["data"]["config"]["projectRoots"] == [str(tmp.resolve())], effective_config
            assert effective_config["data"]["config"]["maxDiscoveryDepth"] == 4, effective_config
            assert "bin" not in effective_config["data"]["config"]["bridge"], effective_config
            assert effective_config["data"]["config"]["fallback"]["requireVerifiedCwd"] is True, effective_config
            assert effective_config["data"]["config"]["taskIdMiddleToken"] == "L", effective_config
            assert effective_config["data"]["config"]["dashboard"]["maxItems"] == 9, effective_config
            assert "diagnostics" not in effective_config["data"]["config"], effective_config
            editor = effective_config["data"].get("editor") or {}
            editor_fields = [field for section in editor.get("sections", []) for field in section.get("fields", [])]
            assert editor.get("defaults") and any(field.get("path") == "projectRoots" and field.get("control") == "textarea" for field in editor_fields), editor
            pi_field = next((field for field in editor_fields if field.get("path") == "piBin"), None)
            task_token_field = next((field for field in editor_fields if field.get("path") == "taskIdMiddleToken"), None)
            herdr_section = next((section for section in editor.get("sections", []) if section.get("title") == "Herdr communication"), {})
            legacy_section = next((section for section in editor.get("sections", []) if section.get("title") == "Legacy compatibility"), {})
            assert pi_field and pi_field.get("label") == "Legacy Pi command alias" and "Compatibility input" in pi_field.get("help", ""), pi_field
            assert task_token_field and task_token_field.get("label") == "Task ID middle token" and task_token_field.get("placeholder") == "L", task_token_field
            assert herdr_section and legacy_section and legacy_section.get("advanced") is True, editor
            assert not any(field.get("path") == "bridge.bin" for field in editor_fields), editor_fields
            herdr_bin_field = next((field for field in editor_fields if field.get("path") == "herdr.bin"), None)
            harness_field = next((field for field in editor_fields if field.get("path") == "harness.id"), None)
            assert herdr_bin_field and herdr_bin_field.get("label") == "Herdr command", herdr_bin_field
            assert harness_field and any(option.get("value") == "opencode" for option in harness_field.get("options", [])), harness_field
            roundtrip_config = json.loads(json.dumps(effective_config["data"]["config"]))
            roundtrip_config["diagnostics"] = [{"message": "read-only response metadata"}]
            roundtrip_config["configDiagnostics"] = [{"message": "dashboard-only response metadata"}]
            roundtrip_validate = json.loads(handlers["pi_workspace_config_validate"]({"scope": "user", "config": roundtrip_config}))
            assert roundtrip_validate["success"] is True and roundtrip_validate["data"]["valid"] is True, roundtrip_validate
            roundtrip_saved = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": roundtrip_config}))
            assert roundtrip_saved["success"] is True, roundtrip_saved
            saved_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            saved_plugin = saved_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]
            assert "diagnostics" not in saved_plugin and "configDiagnostics" not in saved_plugin, saved_plugin
            override_set = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"bridge": {"extensionOverride": "ext-a"}}}))
            assert override_set["success"] is True, override_set
            assert json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["bridge"]["extensionOverride"] == "ext-a"
            override_cleared = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"bridge": {"extensionOverride": None}}}))
            assert override_cleared["success"] is True and override_cleared["data"]["config"]["bridge"]["extensionOverride"] is None, override_cleared
            cleared_plugin = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]
            assert cleared_plugin["bridge"]["extensionOverride"] is None, cleared_plugin
            alias_nested_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            alias_nested_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"] = {
                "workspaceDashboardEnabled": False,
                "workspaceDashboardMaxItems": 13,
                "allow_tmux_fallback": True,
                "workspaceBridgeEnabled": False,
            }
            (pi_dir / "settings.json").write_text(json.dumps(alias_nested_doc), encoding="utf8")
            merged_nested = module.config.resolve_config({"cwd": str(tmp)})
            assert merged_nested.dashboard.enabled is False and merged_nested.dashboard.maxItems == 13, merged_nested.to_dict()
            assert merged_nested.fallback.allowTmuxSendKeys is True, merged_nested.to_dict()
            assert merged_nested.bridge.enabled is False, merged_nested.to_dict()
            assert any(diag.get("key") == "workspaceDashboardEnabled" and diag.get("compatibility") for diag in merged_nested.diagnostics), merged_nested.diagnostics
            (pi_dir / "settings.json").write_text(json.dumps(saved_doc), encoding="utf8")
            invalid_persist_dir = tmp / "invalid-persist"
            invalid_persist_dir.mkdir()
            invalid_persist = invalid_persist_dir / "settings.json"
            invalid_persist.write_text(json.dumps({"vstack": {"extensionManager": {"config": {"hermes-coding-workspaces": {"dashboard": "bad", "bridge": [], "fallback": "bad"}}}}}), encoding="utf8")
            os.environ["PI_CODING_AGENT_DIR"] = str(invalid_persist_dir)
            invalid_persist_config = module.config.resolve_config({"workspaceRoot": str(workspace_root)})
            assert any("dashboard must be an object" in str(diag.get("message")) for diag in invalid_persist_config.diagnostics), invalid_persist_config.diagnostics
            assert any("bridge must be an object" in str(diag.get("message")) for diag in invalid_persist_config.diagnostics), invalid_persist_config.diagnostics
            assert any("fallback must be an object" in str(diag.get("message")) for diag in invalid_persist_config.diagnostics), invalid_persist_config.diagnostics
            os.environ["PI_CODING_AGENT_DIR"] = str(pi_dir)
            partial_user = json.loads(handlers["pi_workspace_config_set"]({"scope": "user", "config": {"dashboard": {"maxItems": 11}}}))
            assert partial_user["success"] is True, partial_user
            partial_user_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            partial_user_plugin = partial_user_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]
            assert partial_user_doc["topLevelKeep"] == {"ok": True}, partial_user_doc
            assert partial_user_doc["vstack"]["extensionManager"]["config"]["unrelated-plugin"] == {"keep": True}, partial_user_doc
            assert partial_user_plugin["workspaceRoot"] == str(workspace_root.resolve()), partial_user_plugin
            assert partial_user_plugin["projectRoots"] == [str(tmp.resolve())], partial_user_plugin
            assert "bin" not in partial_user_plugin.get("bridge", {}), partial_user_plugin
            assert partial_user_plugin["dashboard"]["maxItems"] == 11, partial_user_plugin
            missing_roots_doc = partial_user_doc
            missing_roots_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["projectRoots"] = [str(tmp / "missing-root")]
            (pi_dir / "settings.json").write_text(json.dumps(missing_roots_doc), encoding="utf8")
            repair_get = json.loads(handlers["pi_workspace_config_get"]({"scope": "user", "cwd": str(tmp)}))
            assert repair_get["success"] is True and any("project root does not exist" in str(diag.get("message")) for diag in repair_get["data"]["diagnostics"]), repair_get
            repair_list = json.loads(handlers["pi_workspace_list"]({"workspaceRoot": str(workspace_root), "cwd": str(tmp)}))
            assert repair_list["success"] is True, repair_list
            assert any("project root does not exist" in str(diag.get("message")) for diag in repair_list["data"]["configDiagnostics"]), repair_list
            partial_user_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["projectRoots"] = [str(tmp.resolve())]
            (pi_dir / "settings.json").write_text(json.dumps(partial_user_doc), encoding="utf8")
            project_doc_before = json.loads((project / ".pi" / "settings.json").read_text(encoding="utf8"))
            project_doc_before.setdefault("vstack", {}).setdefault("extensionManager", {}).setdefault("config", {})["project-unrelated"] = {"keep": "project"}
            project_doc_before["projectTopKeep"] = True
            (project / ".pi" / "settings.json").write_text(json.dumps(project_doc_before), encoding="utf8")
            project_saved = json.loads(handlers["pi_workspace_config_set"]({"scope": "project", "cwd": str(project), "config": {"workspaceRoot": str(workspace_root), "projectRoots": [str(tmp)], "maxDiscoveryDepth": 2, "dashboard": {"maxItems": 5}}}))
            assert project_saved["success"] is True and project_saved["data"]["scope"] == "project", project_saved
            project_partial_saved = json.loads(handlers["pi_workspace_config_set"]({"scope": "project", "cwd": str(project), "config": {"bridge": {"enabled": False}}}))
            assert project_partial_saved["success"] is True, project_partial_saved
            project_doc = json.loads((project / ".pi" / "settings.json").read_text(encoding="utf8"))
            project_plugin = project_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]
            assert project_doc["projectTopKeep"] is True and project_doc["vstack"]["extensionManager"]["config"]["project-unrelated"] == {"keep": "project"}, project_doc
            assert project_plugin["maxDiscoveryDepth"] == 2, project_doc
            assert project_plugin["workspaceRoot"] == str(workspace_root.resolve()), project_doc
            assert project_plugin["projectRoots"] == [str(tmp.resolve())], project_doc
            assert project_plugin["dashboard"]["maxItems"] == 5, project_doc
            assert project_plugin["bridge"]["enabled"] is False, project_doc
            atomic_target = tmp / "atomic-settings.json"
            atomic_target.write_text(json.dumps({"keep": True}), encoding="utf8")
            original_replace = module.config.os.replace
            try:
                def failing_replace(src, dst):
                    raise OSError("forced replace failure")

                module.config.os.replace = failing_replace
                try:
                    module.config.atomic_write_json(atomic_target, {"keep": False})
                except OSError:
                    pass
                else:
                    raise AssertionError("atomic_write_json should surface replace failures")
            finally:
                module.config.os.replace = original_replace
            assert json.loads(atomic_target.read_text(encoding="utf8")) == {"keep": True}

            for invalid_create_task in ("/tmp", "tmp/", "/tmp/", "a\\b", ".", "..", "../x"):
                invalid_create = json.loads(handlers["pi_workspace_create"]({"taskRef": invalid_create_task, "repos": [str(repo)], "workspaceRoot": str(workspace_root), "tmuxEnabled": False}))
                assert invalid_create["success"] is False and "task_id must be a slug" in invalid_create["error"], (invalid_create_task, invalid_create)

            created = json.loads(
                handlers["pi_workspace_create"](
                    {
                        "taskRef": "t_native001",
                        "repos": [str(repo)],
                        "workspaceRoot": str(workspace_root),
                        "prompt": "do it",
                        "tmuxEnabled": False,
                        "launchPiDefault": False,
                    }
                )
            )
            assert created["success"] is True, created
            worktree = workspace_root / "t_native001" / "repo"
            metadata = workspace_root / "t_native001" / ".pepito-workspace.yaml"
            assert worktree.exists(), created
            assert metadata.exists(), created
            md = json.loads(metadata.read_text())
            assert md["kind"] == "pepito-workspace"
            assert md["tmux"]["enabled"] is False, created
            assert md["tmux"]["prompts"][-1]["deliveryMethod"] == "inline" and md["tmux"]["prompts"][-1]["deliveryState"] == "none", md
            assert "promptArtifact" not in md["tmux"]["prompts"][-1], md
            assert not (workspace_root / "t_native001" / ".pepito" / "prompts").exists(), created
            assert (workspace_root / "t_native001" / ".pepito" / "history.jsonl").exists(), created
            assert md["artifacts"]["result"].endswith(".pepito/result.json"), md

            replay = json.loads(
                handlers["pi_workspace_create"](
                    {"taskRef": "t_native001", "repos": [str(repo)], "workspaceRoot": str(workspace_root), "prompt": "do it", "tmuxEnabled": False, "launchPiDefault": False}
                )
            )
            assert replay["success"] is True and replay["data"].get("reused") is True, replay
            assert len(replay["data"]["tmux"]["prompts"]) == 1, replay

            state = json.loads(handlers["pi_workspace_state"]({"taskRef": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert state["success"] is True, state
            assert state["data"]["repos"][0]["worktreeExists"] is True, state
            assert state["data"]["snapshot"]["taskState"] in {"unknown", "waiting"}, state
            legacy_state_alias = json.loads(handlers["pi_workspace_state"]({"task_id": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert legacy_state_alias["success"] is True, legacy_state_alias

            follow = json.loads(
                handlers["pi_workspace_follow_up"](
                    {
                        "taskRef": "t_native001",
                        "workspaceRoot": str(workspace_root),
                        "prompt": "next",
                        "bridge": {"enabled": True},
                    }
                )
            )
            assert follow["success"] is False, follow
            assert follow["data"]["prompt"]["deliveryMethod"] == "herdr", follow
            assert follow["data"]["prompt"]["deliveryState"] == "unavailable", follow
            assert "Herdr send target" in "; ".join(follow["data"].get("diagnostics", [])), follow

            manual = json.loads(
                handlers["pi_workspace_send"](
                    {"taskRef": "t_native001", "workspaceRoot": str(workspace_root), "prompt": "manual", "bridge": {"enabled": False}, "fallback": {"enabled": False}}
                )
            )
            assert manual["success"] is False, manual
            assert manual["data"]["prompt"]["deliveryState"] == "unavailable", manual
            assert manual["data"]["prompt"]["deliveryMethod"] == "herdr", manual

            abort = json.loads(handlers["pi_workspace_abort"]({"taskRef": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert abort["success"] is False, abort
            assert abort["data"]["status"] == "unavailable", abort

            hist = json.loads(handlers["pi_workspace_history"]({"task_id": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert len(hist["data"]["prompts"]) >= 3, hist
            assert hist["data"]["events"], hist

            dashboard = json.loads(handlers["pi_workspace_dashboard_list"]({"workspaceRoot": str(workspace_root), "cwd": str(project)}))
            assert dashboard["success"] is True, dashboard
            assert any(item["taskRef"] == "t_native001" for item in dashboard["data"]["items"]), dashboard
            assert dashboard["data"]["config"]["workspaceRoot"] == str(workspace_root.resolve()), dashboard
            assert dashboard["data"]["config"]["projectRoots"] == [str(tmp.resolve())], dashboard
            assert dashboard["data"]["config"]["maxDiscoveryDepth"] == 2, dashboard
            assert dashboard["data"]["config"]["bridge"]["enabled"] is False, dashboard
            assert dashboard["data"]["config"]["fallback"]["requireVerifiedCwd"] is True, dashboard
            assert dashboard["data"]["config"]["dashboard"]["maxItems"] == 5, dashboard
            assert "configDiagnostics" in dashboard["data"], dashboard
            filtered_collection = module.dashboard_model.dashboard_collection(
                [
                    {"taskRef": "active-one", "workspaceState": "ready", "sessionState": "active", "taskState": "running", "metadata": {}, "diagnostics": []},
                    {"taskRef": "inactive-one", "workspaceState": "ready", "sessionState": "inactive", "taskState": "unknown", "metadata": {}, "diagnostics": []},
                ],
                {"dashboard": {"showInactive": False, "maxItems": 1}},
            )
            assert [item["taskRef"] for item in filtered_collection["items"]] == ["active-one"], filtered_collection
            detail_config = json.loads(handlers["pi_workspace_dashboard_detail"]({"taskRef": "t_native001", "workspaceRoot": str(workspace_root), "cwd": str(project)}))
            assert detail_config["success"] is True, detail_config
            assert detail_config["data"]["config"]["workspaceRoot"] == str(workspace_root.resolve()), detail_config
            assert detail_config["data"]["config"]["projectRoots"] == [str(tmp.resolve())], detail_config
            assert detail_config["data"]["config"]["maxDiscoveryDepth"] == 2, detail_config
            assert detail_config["data"]["config"]["bridge"]["enabled"] is False, detail_config
            assert detail_config["data"]["config"]["fallback"]["requireVerifiedCwd"] is True, detail_config
            assert detail_config["data"]["config"]["dashboard"]["maxItems"] == 5, detail_config
            user_wrong_doc = json.loads((pi_dir / "settings.json").read_text(encoding="utf8"))
            user_wrong_doc["vstack"]["extensionManager"]["config"]["hermes-coding-workspaces"]["workspaceRoot"] = str(tmp / "wrong-user-root")
            (pi_dir / "settings.json").write_text(json.dumps(user_wrong_doc), encoding="utf8")
            route_status = dashboard_plugin_api._dashboard_list({"cwd": str(project), "scope": "project"})
            assert route_status["success"] is True and route_status["data"]["config"]["workspaceRoot"] == str(workspace_root.resolve()), route_status
            assert any(item["taskRef"] == "t_native001" for item in route_status["data"]["items"]), route_status
            route_action = dashboard_plugin_api._dashboard_action("t_native001", "open", {"cwd": str(project), "scope": "project", "launchHarnessDefault": False, "tmuxEnabled": False})
            assert route_action["success"] is True and route_action["data"]["action"] == "open", route_action
            route_detail = dashboard_plugin_api._dashboard_detail("t_native001", {"cwd": str(project), "scope": "project"})
            assert route_detail["success"] is True and route_detail["data"]["item"]["taskRef"] == "t_native001", route_detail
            route_config = dashboard_plugin_api._config_get({"cwd": str(project), "scope": "project"})
            assert route_config["success"] is True and route_config["data"]["config"]["maxDiscoveryDepth"] == 2, route_config
            route_validate = dashboard_plugin_api._config_validate({"scope": "user", "config": {"workspaceRoot": str(workspace_root), "projectRoots": [str(tmp)], "bridge": {"enabled": False}}})
            assert route_validate["success"] is True and route_validate["data"]["valid"] is True and route_validate["data"]["scope"] == "user" and "settingsPath" in route_validate["data"], route_validate
            route_numeric_invalid = asyncio.run(dashboard_plugin_api.config_validate(None, {"scope": "user", "config": {"maxDiscoveryDepth": -1}}))
            assert route_numeric_invalid["success"] is False and route_numeric_invalid["errors"][0]["code"] == "invalid-config" and "correlationId" not in route_numeric_invalid, route_numeric_invalid
            route_validate_bad = asyncio.run(dashboard_plugin_api.config_validate(None, {"scope": "user", "config": {"notAConfigField": True}}))
            assert route_validate_bad["success"] is False and route_validate_bad["errors"] and route_validate_bad["diagnostics"], route_validate_bad
            route_validate_reserved = asyncio.run(dashboard_plugin_api.config_validate(None, {"scope": "user", "config": {"scope": "project"}}))
            assert route_validate_reserved["success"] is False and "unknown config field" in route_validate_reserved["error"], route_validate_reserved
            unexpected_value_error = dashboard_plugin_api._safe_call("unexpected-probe", lambda: (_ for _ in ()).throw(ValueError("surprise internal value error")))
            assert unexpected_value_error["success"] is False and unexpected_value_error["correlationId"] and "surprise internal" not in unexpected_value_error["error"], unexpected_value_error
            backend_config_tools = dashboard_plugin_api._backend_module("config_tools")
            backend_original_canonical = backend_config_tools.config.canonical_persisted_config
            backend_original_persist = backend_config_tools.config.persist_config
            try:
                def backend_boom(*_args, **_kwargs):
                    raise RuntimeError("surprise backend config failure")

                backend_config_tools.config.canonical_persisted_config = backend_boom
                route_unexpected_validate = asyncio.run(dashboard_plugin_api.config_validate(None, {"scope": "user", "config": {}}))
                assert route_unexpected_validate["success"] is False and route_unexpected_validate["errors"][0]["code"] == "unexpected-error" and route_unexpected_validate["correlationId"] and "surprise backend" not in route_unexpected_validate["error"], route_unexpected_validate
                backend_config_tools.config.canonical_persisted_config = backend_original_canonical
                backend_config_tools.config.persist_config = backend_boom
                route_unexpected_set = asyncio.run(dashboard_plugin_api.config_set(None, {"scope": "user", "config": {}}))
                assert route_unexpected_set["success"] is False and route_unexpected_set["errors"][0]["code"] == "unexpected-error" and route_unexpected_set["correlationId"] and "surprise backend" not in route_unexpected_set["error"], route_unexpected_set
            finally:
                backend_config_tools.config.canonical_persisted_config = backend_original_canonical
                backend_config_tools.config.persist_config = backend_original_persist
            route_set_bad = asyncio.run(dashboard_plugin_api.config_set(None, {"scope": "user", "config": {"dashboard": {"unknownNested": True}}}))
            assert route_set_bad["success"] is False and "unknown dashboard config field" in route_set_bad["error"], route_set_bad
            for invalid_task in (".", "..", "../x", "a/b", "a\\b"):
                bad_detail = asyncio.run(dashboard_plugin_api.workspace_detail(invalid_task, None))
                assert bad_detail["success"] is False and bad_detail["errors"] and bad_detail["diagnostics"], (invalid_task, bad_detail)
                bad_action = asyncio.run(dashboard_plugin_api.workspace_action(invalid_task, "open", None, {}))
                assert bad_action["success"] is False and bad_action["errors"] and bad_action["diagnostics"], (invalid_task, bad_action)
                bad_state = json.loads(handlers["pi_workspace_dashboard_detail"]({"taskRef": invalid_task, "workspaceRoot": str(workspace_root)}))
                assert bad_state["success"] is False, (invalid_task, bad_state)
            detail = json.loads(handlers["pi_workspace_dashboard_detail"]({"taskRef": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert detail["data"]["item"]["state"] in {"inactive", "waiting", "running", "thinking", "unknown", "error"}, detail
            caps = json.loads(handlers["pi_workspace_dashboard_capabilities"]({"taskRef": "t_native001", "workspaceRoot": str(workspace_root)}))
            assert caps["data"]["actions"]["abort"]["available"] is False, caps
            action = json.loads(handlers["pi_workspace_dashboard_action"]({"task_id": "t_native001", "workspaceRoot": str(workspace_root), "action": "open"}))
            assert action["data"]["status"] == "manual-action-required", action

            direct_api = module.dashboard_api.WorkspaceDashboardAPI.__new__(module.dashboard_api.WorkspaceDashboardAPI)
            calls = []

            class FakeControls:
                def send(self, task_id, prompt, *, kind="send"):
                    calls.append(("send", task_id, prompt, kind))
                    return {"success": True, "data": {"action": kind, "prompt": prompt}}

                def abort(self, task_id):
                    calls.append(("abort", task_id))
                    return {"success": False, "data": {"action": "abort"}}

                def stop(self, task_id):
                    calls.append(("stop", task_id))
                    return {"success": True, "data": {"action": "stop"}}

                def attach(self, task_id):
                    calls.append(("attach", task_id))
                    return {"success": True, "data": {"action": "attach"}}

                def open(self, task_id, prompt=None):
                    calls.append(("open", task_id, prompt))
                    return {"success": True, "data": {"action": "open", "prompt": prompt}}

                def clean(self, task_id, *, confirm=False):
                    calls.append(("clean", task_id, confirm))
                    return {"success": True, "data": {"action": "clean", "confirm": confirm}}

            direct_api.controls = FakeControls()
            direct_api.refresh = lambda task_id=None: calls.append(("refresh", task_id)) or {"success": True, "data": {"action": "refresh", "task_id": task_id}}
            assert direct_api.action("t_direct", "refresh")["data"]["action"] == "refresh"
            assert direct_api.action("t_direct", "send", {"prompt": "send prompt"})["data"]["action"] == "send"
            assert direct_api.action("t_direct", "follow-up", {"prompt": "follow prompt"})["data"]["action"] == "follow-up"
            assert direct_api.action("t_direct", "steer", {"prompt": "steer prompt"})["data"]["action"] == "steer"
            try:
                direct_api.action("t_direct", "send", {})
            except module.workspace_manager.WorkspaceValidationError:
                pass
            else:
                raise AssertionError("dashboard send without prompt should fail validation")
            assert direct_api.action("t_direct", "abort")["data"]["action"] == "abort"
            assert direct_api.action("t_direct", "attach")["data"]["action"] == "attach"
            assert direct_api.action("t_direct", "open")["data"]["action"] == "open"
            clean_result = direct_api.action("t_direct", "clean", {"confirm": True})
            assert clean_result["data"]["confirm"] is True, clean_result
            assert ("clean", "t_direct", True) in calls, calls

            original_dashboard_api_cls = module.dashboard_api.WorkspaceDashboardAPI
            wrapped_calls = []

            class WrapperFakeAPI:
                def __init__(self, args):
                    self.args = args

                def action(self, task_id, action_name, payload):
                    wrapped_calls.append((task_id, action_name, payload))
                    return {"success": True, "data": {"task_id": task_id, "action": action_name, "payload": payload}}

            try:
                module.dashboard_api.WorkspaceDashboardAPI = WrapperFakeAPI
                wrapped = json.loads(handlers["pi_workspace_dashboard_action"]({"task_id": "legacy-task", "action": "send", "payload": {"prompt": "wrapped prompt"}}))
                assert wrapped["success"] is True and wrapped_calls == [("legacy-task", "send", {"prompt": "wrapped prompt"})], (wrapped, wrapped_calls)
            finally:
                module.dashboard_api.WorkspaceDashboardAPI = original_dashboard_api_cls

            matrix_root = tmp / "matrix"
            matrix_root.mkdir()

            def matrix_snapshot(name: str, metadata_extra: dict, *, bridge_state: dict | None = None, result: dict | None = None):
                task_path = matrix_root / name
                task_path.mkdir()
                (task_path / ".pepito").mkdir(exist_ok=True)
                if bridge_state is not None:
                    (task_path / ".pepito" / "bridge-state.json").write_text(json.dumps(bridge_state), encoding="utf8")
                if result is not None:
                    (task_path / ".pepito" / "result.json").write_text(json.dumps(result), encoding="utf8")
                metadata_for_matrix = {
                    "taskRef": name,
                    "status": "ready",
                    "workspaceRoot": str(matrix_root),
                    "taskWorkspacePath": str(task_path),
                    "repos": [],
                    "tmux": {"enabled": False, "prompts": []},
                    **metadata_extra,
                }
                snapshot = module.runtime_state.build_snapshot(task_path, metadata_for_matrix, module.config.resolve_config({"workspaceRoot": str(matrix_root), "bridge": {"enabled": False}})).to_dict()
                return snapshot, module.dashboard_model.dashboard_item(snapshot)

            running_snapshot, running_item = matrix_snapshot("running", {}, bridge_state={"status": "live", "taskState": "running"})
            assert running_snapshot["taskState"] == "running" and running_item["state"] == "running", running_item
            herdr_live_snapshot, herdr_live_item = matrix_snapshot("herdr-live", {"herdr": {"available": True, "paneId": "pane-1", "workspaceId": "workspace-1", "harness": {"id": "opencode", "label": "OpenCode"}}})
            assert herdr_live_snapshot["taskState"] == "running" and herdr_live_item["state"] == "running", herdr_live_item
            assert herdr_live_item["lastMessage"] == "Herdr live · OpenCode", herdr_live_item
            assert herdr_live_item["primarySendAction"] == "send" and herdr_live_item["visibleActions"] == ["send", "inspect", "refresh", "open", "stop", "clean"], herdr_live_item
            assert "attach" not in herdr_live_item["visibleActions"] and "follow-up" not in herdr_live_item["visibleActions"] and "steer" not in herdr_live_item["visibleActions"], herdr_live_item
            history_task_path = matrix_root / "history-case"
            history_task_path.mkdir()
            (history_task_path / ".pepito").mkdir()
            (history_task_path / ".pepito" / "history.jsonl").write_text(json.dumps({"timestamp": "2026-06-19T00:00:00Z", "type": "control", "action": "send", "prompt": {"kind": "send", "promptText": "  Trim  this   "}}) + "\n", encoding="utf8")
            history_snapshot = module.runtime_state.build_snapshot(
                history_task_path,
                {"taskRef": "history-case", "status": "ready", "workspaceRoot": str(matrix_root), "taskWorkspacePath": str(history_task_path), "repos": [], "tmux": {"enabled": False, "prompts": []}, "herdr": {"available": True, "paneId": "pane-2", "workspaceId": "workspace-2", "harness": {"id": "opencode", "label": "OpenCode"}}},
                module.config.resolve_config({"workspaceRoot": str(matrix_root), "bridge": {"enabled": False}}),
            ).to_dict()
            history_item = module.dashboard_model.dashboard_item(history_snapshot)
            assert history_item["lastMessage"] == "send: Trim this", history_item
            mixed_task_path = matrix_root / "mixed-case"
            mixed_task_path.mkdir()
            (mixed_task_path / ".pepito").mkdir()
            (mixed_task_path / ".pepito" / "history.jsonl").write_text(json.dumps({"timestamp": "2026-06-19T00:00:00Z", "type": "control", "action": "send", "prompt": {"kind": "send", "promptText": "older prompt"}}) + "\n", encoding="utf8")
            (mixed_task_path / ".pepito" / "result.json").write_text(json.dumps({"status": "completed", "summary": "final result"}), encoding="utf8")
            mixed_snapshot = module.runtime_state.build_snapshot(
                mixed_task_path,
                {"taskRef": "mixed-case", "status": "ready", "workspaceRoot": str(matrix_root), "taskWorkspacePath": str(mixed_task_path), "repos": [], "tmux": {"enabled": False, "prompts": []}, "herdr": {"available": True, "paneId": "pane-3", "workspaceId": "workspace-3", "harness": {"id": "opencode", "label": "OpenCode"}}},
                module.config.resolve_config({"workspaceRoot": str(matrix_root), "bridge": {"enabled": False}}),
            ).to_dict()
            mixed_item = module.dashboard_model.dashboard_item(mixed_snapshot)
            assert mixed_item["lastMessage"] == "result completed: final result", mixed_item
            thinking_snapshot, thinking_item = matrix_snapshot("thinking", {}, bridge_state={"status": "live", "isIdle": False})
            assert thinking_snapshot["taskState"] == "thinking" and thinking_item["state"] == "thinking", thinking_item
            waiting_snapshot, waiting_item = matrix_snapshot("waiting", {}, bridge_state={"status": "live", "taskState": "waiting"})
            assert waiting_snapshot["taskState"] == "waiting" and waiting_item["state"] == "waiting", waiting_item
            for bridge_status, bridge_task_state in (("unknown", "running"), ("unknown", "waiting"), ("stale", "running"), ("unavailable", "thinking"), ("offline", "running"), ("offline", "waiting")):
                unverified_snapshot, unverified_item = matrix_snapshot(
                    f"unverified-{bridge_status}-{bridge_task_state}",
                    {},
                    bridge_state={"status": bridge_status, "taskState": bridge_task_state, "diagnostics": "bad" if bridge_status == "offline" and bridge_task_state == "waiting" else []},
                )
                assert unverified_snapshot["taskState"] not in {"running", "thinking", "waiting"}, unverified_snapshot
                assert unverified_item["state"] not in {"running", "thinking", "waiting"}, unverified_item
                assert unverified_snapshot["degraded"] is True and unverified_snapshot["diagnostics"], unverified_snapshot
                if bridge_status == "offline" and bridge_task_state == "waiting":
                    assert any(diagnostic.get("invalidDiagnostics") == "bad" for diagnostic in unverified_snapshot["diagnostics"]), unverified_snapshot
            failed_snapshot, failed_item = matrix_snapshot("failed", {"status": "failed"})
            assert failed_snapshot["taskState"] == "failed" and failed_item["state"] == "error", failed_item
            unknown_snapshot, unknown_item = matrix_snapshot("unknown", {})
            assert unknown_snapshot["taskState"] == "unknown" and unknown_item["state"] == "inactive", unknown_item
            completed_snapshot, completed_item = matrix_snapshot("completed", {}, bridge_state={"status": "live"}, result={"status": "completed", "summary": "done"})
            assert completed_snapshot["taskState"] == "completed" and completed_item["state"] == "inactive", completed_item
            assert completed_item["lastMessage"] == "result completed: done", completed_item
            blocked_snapshot, blocked_item = matrix_snapshot("blocked", {}, result={"status": "blocked"})
            assert blocked_snapshot["taskState"] == "blocked" and blocked_item["state"] == "error", blocked_item
            aborted_snapshot, aborted_item = matrix_snapshot("aborted", {}, result={"status": "aborted"})
            assert aborted_snapshot["taskState"] == "aborted" and aborted_item["state"] == "error", aborted_item
            errored_snapshot, errored_item = matrix_snapshot("errored", {}, result={"status": "failed", "diagnostics": ["boom"]})
            assert errored_snapshot["taskState"] == "failed" and errored_item["diagnostics"], errored_item
            malformed_bridge_path = matrix_root / "malformed-bridge"
            malformed_bridge_path.mkdir()
            (malformed_bridge_path / ".pepito").mkdir()
            (malformed_bridge_path / ".pepito" / "bridge-state.json").write_text("{not json", encoding="utf8")
            malformed_snapshot = module.runtime_state.build_snapshot(
                malformed_bridge_path,
                {"taskRef": "malformed-bridge", "status": "ready", "workspaceRoot": str(matrix_root), "taskWorkspacePath": str(malformed_bridge_path), "repos": [], "tmux": {"enabled": False, "prompts": []}},
                module.config.resolve_config({"workspaceRoot": str(matrix_root)}),
            ).to_dict()
            assert malformed_snapshot["bridge"]["status"] == "unknown" and malformed_snapshot["degraded"] is True and malformed_snapshot["diagnostics"], malformed_snapshot
            non_object_bridge_path = matrix_root / "non-object-bridge"
            non_object_bridge_path.mkdir()
            (non_object_bridge_path / ".pepito").mkdir()
            (non_object_bridge_path / ".pepito" / "bridge-state.json").write_text(json.dumps(["live"]), encoding="utf8")
            non_object_snapshot = module.runtime_state.build_snapshot(
                non_object_bridge_path,
                {"taskRef": "non-object-bridge", "status": "ready", "workspaceRoot": str(matrix_root), "taskWorkspacePath": str(non_object_bridge_path), "repos": [], "tmux": {"enabled": False, "prompts": []}},
                module.config.resolve_config({"workspaceRoot": str(matrix_root)}),
            ).to_dict()
            assert non_object_snapshot["bridge"]["status"] == "unknown" and non_object_snapshot["sessionState"] != "active", non_object_snapshot

            mismatch_config = module.config.resolve_config({"workspaceRoot": str(workspace_root), "bridge": {"enabled": False}, "fallback": {"enabled": True, "allowTmuxSendKeys": True, "requireVerifiedCwd": True}})
            outcome = module.transports.TmuxFallbackTransport(mismatch_config).send({"taskRef": "x", "taskWorkspacePath": str(tmp), "tmux": {"sessionName": "fake"}}, str(metadata), "send", snapshot={"tmux": {"cwdStatus": "mismatch"}})
            assert outcome.status == "unavailable" and "requires verified cwd" in " ".join(outcome.diagnostics), outcome
            unknown_caps = module.controls.capabilities_for_snapshot({"workspaceState": "ready", "sessionState": "inactive", "taskState": "unknown", "metadata": {"taskRef": "x"}, "bridge": {"status": "unknown"}, "tmux": {"cwdStatus": "unknown"}}, {"fallback": {"allowTmuxSendKeys": False}})
            assert unknown_caps["actions"]["send"]["transport"] == "herdr" and unknown_caps["actions"]["send"]["available"] is False, unknown_caps
            active_task_state = module.runtime_state.task_state_from_evidence({}, "active", {"status": "live"}, [], None, {"status": "live", "harness": {"label": "OpenCode"}})
            assert active_task_state[0] == "running" and "Herdr harness session is active" in active_task_state[1] and "terminal result" not in active_task_state[1], active_task_state

            saved_config_which = module.config.shutil.which
            saved_runtime_bridge_resolver = module.runtime_state.resolve_bridge_client
            saved_transport_bridge_resolver = module.transports.resolve_bridge_client
            try:
                def missing_bridge_resolver(*, cwd=None):
                    return module.config.BridgeClientResolution(None, ["PATH:pi-bridge", str(Path(cwd or tmp) / ".pi" / "bin" / "pi-bridge")])

                module.runtime_state.resolve_bridge_client = missing_bridge_resolver
                module.transports.resolve_bridge_client = missing_bridge_resolver
                missing_bridge_config = module.config.resolve_config({"workspaceRoot": str(matrix_root), "bridge": {"enabled": True}})
                missing_bridge = module.runtime_state.inspect_bridge(tmp, {"taskRef": "missing-bridge", "taskWorkspacePath": str(tmp), "repos": []}, missing_bridge_config)
                assert missing_bridge["status"] == "unavailable" and missing_bridge["diagnostics"][0]["message"].startswith("bridge unavailable") and "PATH:pi-bridge" in missing_bridge["diagnostics"][0]["searched"], missing_bridge
                missing_transport = module.transports.PiBridgeTransport(missing_bridge_config).send({"taskRef": "missing-bridge", "taskWorkspacePath": str(tmp), "repos": []}, "prompt", "send")
                assert missing_transport.status == "unavailable" and "bridge unavailable" in " ".join(missing_transport.diagnostics), missing_transport
                module.runtime_state.resolve_bridge_client = module.config.resolve_bridge_client
                module.transports.resolve_bridge_client = module.config.resolve_bridge_client
                module.config.shutil.which = lambda name: None
                local_bridge = tmp / "bridge-project" / ".pi" / "bin" / "pi-bridge"
                local_bridge.parent.mkdir(parents=True)
                local_bridge.write_text("#!/usr/bin/env sh\n", encoding="utf8")
                local_bridge.chmod(local_bridge.stat().st_mode | stat.S_IXUSR)
                bridge_project = tmp / "bridge-project"
                resolved_local_bridge = module.config.resolve_bridge_client(cwd=bridge_project)
                assert resolved_local_bridge.command == str(local_bridge), resolved_local_bridge
                repo_local_config = module.config.resolve_config({"workspaceRoot": str(matrix_root), "bridge": {"enabled": True}})
                repo_local_metadata = {"taskRef": "repo-local-bridge", "taskWorkspacePath": str(matrix_root / "repo-local-bridge"), "repos": [{"worktreePath": str(bridge_project)}]}
                repo_local_bridge = module.runtime_state.inspect_bridge(matrix_root / "repo-local-bridge", repo_local_metadata, repo_local_config)
                assert repo_local_bridge["status"] == "unknown" and "bridge target discovery" in repo_local_bridge["diagnostics"][0]["message"], repo_local_bridge
                saved_transport_run = module.transports.subprocess.run
                try:
                    def fake_repo_local_bridge_run(command, **kwargs):
                        assert command[0] == str(local_bridge), command
                        if command[1] == "list":
                            return subprocess.CompletedProcess(command, 0, json.dumps([{"pid": 8181, "cwd": str(bridge_project), "alive": True, "socketExists": True, "stale": False}]), "")
                        if command[1] == "request":
                            return subprocess.CompletedProcess(command, 0, "repo-local-corr", "")
                        return subprocess.CompletedProcess(command, 2, "", "unexpected command")

                    module.transports.subprocess.run = fake_repo_local_bridge_run
                    repo_local_outcome = module.transports.PiBridgeTransport(repo_local_config).send(repo_local_metadata, "repo local prompt", "send")
                    assert repo_local_outcome.status == "sent" and repo_local_outcome.correlationId == "repo-local-corr", repo_local_outcome
                finally:
                    module.transports.subprocess.run = saved_transport_run
            finally:
                module.config.shutil.which = saved_config_which
                module.runtime_state.resolve_bridge_client = saved_runtime_bridge_resolver
                module.transports.resolve_bridge_client = saved_transport_bridge_resolver

            saved_run = module.runtime_state.run
            saved_which = module.runtime_state.shutil.which
            try:
                module.runtime_state.shutil.which = lambda name: "/usr/bin/tmux" if name == "tmux" else saved_which(name)

                def fake_tmux_run(command, cwd=None, timeout=120, allow_failure=False):
                    if command[1] == "has-session":
                        return subprocess.CompletedProcess(command, 0, "", "")
                    return subprocess.CompletedProcess(command, 1, "", "display failed")

                module.runtime_state.run = fake_tmux_run
                tmux_probe = module.runtime_state.inspect_tmux({"taskRef": "tmux-probe", "taskWorkspacePath": str(tmp), "tmux": {"sessionName": "s"}, "repos": []})
                assert tmux_probe["status"] == "uninspectable" and tmux_probe["diagnostics"], tmux_probe
                assert module.runtime_state.session_state_from_evidence({}, tmux_probe, {"status": "unavailable"}) == "unknown", tmux_probe
                unknown_tmux = {"status": "alive", "cwdStatus": "unknown", "diagnostics": [{"source": "tmux", "message": "cwd unresolved"}]}
                assert module.runtime_state.session_state_from_evidence({}, unknown_tmux, {"status": "unavailable"}) != "active", unknown_tmux
                assert module.runtime_state.task_state_from_evidence({}, "unknown", {"status": "unavailable"}, [], None)[0] == "unknown"
            finally:
                module.runtime_state.run = saved_run
                module.runtime_state.shutil.which = saved_which

            saved_wm_run = module.workspace_manager.run
            saved_wm_which = module.workspace_manager.shutil.which
            reused_tmux_calls = []
            try:
                module.workspace_manager.shutil.which = lambda name: "/usr/bin/tmux" if name == "tmux" else "/usr/bin/pi" if name == "pi" else saved_wm_which(name)

                def fake_wm_run(command, cwd=None, timeout=120, allow_failure=False):
                    if command and command[0] == "tmux":
                        reused_tmux_calls.append(command)
                    if command[1] == "has-session":
                        return subprocess.CompletedProcess(command, 0, "", "")
                    return subprocess.CompletedProcess(command, 0, "", "")

                module.workspace_manager.run = fake_wm_run
                fake_md = {"taskRef": "reuse-ok", "taskWorkspacePath": str(tmp), "repos": [{"worktreePath": str(tmp)}], "tmux": {"prompts": [{"promptText": "launch"}]}}
                launched = module.workspace_manager.launch_tmux(fake_md, {"pi_bin": "pi"}, launch_pi=True)
                assert launched["launch"]["status"] == "reused", launched
                assert not any(command[1] == "send-keys" for command in reused_tmux_calls), reused_tmux_calls
            finally:
                module.workspace_manager.run = saved_wm_run
                module.workspace_manager.shutil.which = saved_wm_which

            saved_wm_which = module.workspace_manager.shutil.which
            saved_herdr_which = module.herdr_client.shutil.which
            saved_herdr_run = module.herdr_client.subprocess.run
            herdr_calls = []
            try:
                def fake_which(name):
                    if name in {"pi", "herdr", "codex", "opencode"}:
                        return f"/usr/bin/{name}"
                    return saved_wm_which(name)

                def fake_herdr_run(command, **kwargs):
                    herdr_calls.append(command)
                    prior = herdr_calls[:-1]
                    workspace_exists = any(call[1:3] == ["workspace", "create"] for call in prior)
                    tab_exists = any(call[1:3] == ["tab", "create"] for call in prior)
                    if command[1:3] == ["workspace", "list"]:
                        workspaces = [{"workspace_id": "w1", "label": "pepito-herdr-ok"}] if workspace_exists else []
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:workspace:list", "result": {"workspaces": workspaces}}), "")
                    if command[1:3] == ["workspace", "create"]:
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:workspace:create", "result": {"workspace": {"workspace_id": "w1"}, "root_pane": {"pane_id": "w1:p1", "tab_id": "w1:t1", "workspace_id": "w1", "cwd": str(tmp)}}}), "")
                    if command[1:3] == ["tab", "list"]:
                        tabs = [{"tab_id": "w1:t2", "workspace_id": "w1", "label": "pi"}] if tab_exists else []
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:tab:list", "result": {"tabs": tabs}}), "")
                    if command[1:3] == ["tab", "create"]:
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:tab:create", "result": {"tab": {"tab_id": "w1:t2"}, "root_pane": {"pane_id": "w1:p2", "tab_id": "w1:t2"}}}), "")
                    if command[1:3] == ["pane", "list"]:
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:pane:list", "result": {"panes": []}}), "")
                    if command[1:3] == ["agent", "start"]:
                        return subprocess.CompletedProcess(command, 0, json.dumps({"id": "cli:agent:start", "result": {"pane": {"pane_id": "w1:p3", "tab_id": "w1:t1", "workspace_id": "w1"}}}), "")
                    if command[1:3] == ["pane", "send-text"]:
                        return subprocess.CompletedProcess(command, 0, "", "")
                    if command[1:3] == ["pane", "send-keys"]:
                        return subprocess.CompletedProcess(command, 0, "cli:pane:send-keys", "")
                    return saved_herdr_run(command, **kwargs)

                module.workspace_manager.shutil.which = fake_which
                module.herdr_client.shutil.which = fake_which
                module.herdr_client.subprocess.run = fake_herdr_run
                fake_md = {"taskRef": "herdr-ok", "taskWorkspacePath": str(tmp), "repos": [{"worktreePath": str(tmp)}], "tmux": {"prompts": []}}
                launched = module.workspace_manager.launch_herdr(fake_md, {"harness": {"id": "pi", "label": "Pi", "argv": ["pi"], "env": {}}, "herdr": {"bin": "herdr", "split": "right"}, "command_timeout": 120}, launch_harness=True)
                assert launched["launch"]["herdrWorkspace"] == "w1", launched
                assert [call[1:3] for call in herdr_calls] == [["workspace", "list"], ["workspace", "create"], ["tab", "list"], ["pane", "list"], ["agent", "start"]], herdr_calls
                assert "--tab" in herdr_calls[4] and herdr_calls[4][herdr_calls[4].index("--tab") + 1] == "w1:t1", herdr_calls
                assert herdr_calls[4][3] == "herdr-ok-pi" and herdr_calls[4][-2:] == ["--", "pi"], herdr_calls
            finally:
                module.workspace_manager.shutil.which = saved_wm_which
                module.herdr_client.shutil.which = saved_herdr_which
                module.herdr_client.subprocess.run = saved_herdr_run

            legacy = workspace_root / "legacy-yaml"
            legacy.mkdir()
            (legacy / ".pepito-workspace.yaml").write_text(
                f"""schemaVersion: 1
kind: pepito-workspace
taskRef: legacy-yaml
projectKey: demo
status: ready
workspaceRoot: {workspace_root}
taskWorkspacePath: {legacy}
repos:
  - repoId: repo
    worktreePath: {worktree}
    branch: t_native001
tmux:
  enabled: false
  prompts: []
""",
                encoding="utf8",
            )
            legacy_reader = module.compatibility.LegacyWorkspaceReader()
            legacy_md, legacy_diags = legacy_reader.try_read_metadata(legacy)
            assert legacy_md and legacy_diags, legacy_diags
            legacy_state = json.loads(handlers["pi_workspace_state"]({"taskRef": "legacy-yaml", "workspaceRoot": str(workspace_root)}))
            assert legacy_state["success"] is True, legacy_state
            listed = json.loads(handlers["pi_workspace_list"]({"workspaceRoot": str(workspace_root)}))
            assert listed["success"] is True, listed
            assert any(entry.get("taskRef") == "legacy-yaml" for entry in listed["data"]["entries"]), listed
            assert not listed["data"]["skipped"], listed
            for project_key in ("alpha", "beta"):
                project_path = workspace_root / f"filter-{project_key}"
                project_path.mkdir()
                (project_path / ".pepito-workspace.yaml").write_text(
                    json.dumps({"schemaVersion": 1, "kind": "pepito-workspace", "taskRef": f"filter-{project_key}", "projectKey": project_key, "status": "ready", "workspaceRoot": str(workspace_root), "taskWorkspacePath": str(project_path), "repos": [], "tmux": {"enabled": False, "prompts": []}}),
                    encoding="utf8",
                )
            canonical_filtered = json.loads(handlers["pi_workspace_list"]({"workspaceRoot": str(workspace_root), "projectKey": "alpha"}))
            assert [entry["taskRef"] for entry in canonical_filtered["data"]["entries"]] == ["filter-alpha"], canonical_filtered
            legacy_filtered = json.loads(handlers["pi_workspace_list"]({"workspaceRoot": str(workspace_root), "project_key": "beta"}))
            assert [entry["taskRef"] for entry in legacy_filtered["data"]["entries"]] == ["filter-beta"], legacy_filtered

            # Task-orchestrator is optional in this repository state; do not fail Hermes Coding Workspaces verification when it is absent.
            task_orchestrator = load_task_orchestrator()
            if task_orchestrator is None:
                print("task_orchestrator_verification: skipped (optional plugin package absent)")
            else:
                provider_mod = importlib.import_module(f"{TASK_ORCH_PACKAGE}.workspace_providers.pi_workspaces")
                executor_mod = importlib.import_module(f"{TASK_ORCH_PACKAGE}.executors.pi")
                orchestrator_mod = importlib.import_module(f"{TASK_ORCH_PACKAGE}.orchestrator")
                assert provider_mod and executor_mod and orchestrator_mod
                print("task_orchestrator_verification: available")

    finally:
        if old_pi_dir is None:
            os.environ.pop("PI_CODING_AGENT_DIR", None)
        else:
            os.environ["PI_CODING_AGENT_DIR"] = old_pi_dir

    print(json.dumps({"registered_tools": names, "native_workspace_verification": "ok"}, indent=2))


if __name__ == "__main__":
    main()
