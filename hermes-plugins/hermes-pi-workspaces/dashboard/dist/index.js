(function () {
  "use strict";

  const SDK = window.__HERMES_PLUGIN_SDK__;
  if (!SDK || !window.__HERMES_PLUGINS__) return;

  const React = SDK.React;
  const hooks = SDK.hooks || {};
  const useEffect = hooks.useEffect || React.useEffect;
  const useMemo = hooks.useMemo || React.useMemo;
  const useState = hooks.useState || React.useState;
  const C = SDK.components || {};
  const Card = C.Card || "section";
  const CardHeader = C.CardHeader || "header";
  const CardTitle = C.CardTitle || "h2";
  const CardContent = C.CardContent || "div";
  const Badge = C.Badge || "span";
  const Button = C.Button || "button";
  const apiBase = "/api/plugins/hermes-pi-workspaces";
  const actionRoutePrefix = "/actions/";

  function h(type, props) {
    const children = Array.prototype.slice.call(arguments, 2);
    return React.createElement.apply(React, [type, props].concat(children));
  }

  function query(params) {
    const qs = new URLSearchParams();
    Object.keys(params || {}).forEach(function (key) {
      if (params[key] !== undefined && params[key] !== null && params[key] !== "") qs.set(key, params[key]);
    });
    const text = qs.toString();
    return text ? "?" + text : "";
  }

  function describeApiFailure(resp) {
    if (!resp) return "empty API response";
    const parts = [];
    if (resp.error) parts.push(resp.error);
    if (Array.isArray(resp.errors)) resp.errors.forEach(function (err) { parts.push(err.message || JSON.stringify(err)); });
    if (Array.isArray(resp.diagnostics)) resp.diagnostics.forEach(function (diag) { parts.push(diag.message || JSON.stringify(diag)); });
    return parts.length ? parts.join("; ") : "API returned success=false";
  }

  function fetchJSON(path, options) {
    return SDK.fetchJSON(apiBase + path, options || {}).then(function (resp) {
      if (resp && resp.success === false) throw new Error(describeApiFailure(resp));
      return resp;
    });
  }

  function statusClass(state) {
    if (state === "running" || state === "thinking" || state === "active") return "bg-emerald-500/10 text-emerald-300 border-emerald-500/30";
    if (state === "waiting") return "bg-amber-500/10 text-amber-300 border-amber-500/30";
    if (state === "error") return "bg-red-500/10 text-red-300 border-red-500/30";
    return "bg-muted text-muted-foreground border-border";
  }

  function SummaryRow(props) {
    return h("div", { className: "space-y-1" },
      h("div", { className: "text-xs uppercase tracking-wide text-muted-foreground" }, props.label),
      h("div", { className: "break-all text-sm" }, props.value == null || props.value === "" ? "not set" : String(props.value))
    );
  }

  function ConfigSummary(props) {
    const config = props.config || {};
    const projectRoots = Array.isArray(config.projectRoots) ? config.projectRoots.join(", ") : "";
    const bridge = config.bridge || {};
    const fallback = config.fallback || {};
    return h(Card, null,
      h(CardHeader, null, h(CardTitle, null, "Effective configuration")),
      h(CardContent, { className: "grid gap-3 text-sm md:grid-cols-2" },
        h(SummaryRow, { label: "Workspace root", value: config.workspaceRoot }),
        h(SummaryRow, { label: "Project roots", value: projectRoots }),
        h(SummaryRow, { label: "Max discovery depth", value: config.maxDiscoveryDepth }),
        h(SummaryRow, { label: "Bridge", value: "enabled=" + Boolean(bridge.enabled) + ", bin=" + (bridge.bin || "pi-bridge") }),
        h(SummaryRow, { label: "Fallback", value: "enabled=" + Boolean(fallback.enabled) + ", tmuxSendKeys=" + Boolean(fallback.allowTmuxSendKeys) + ", requireVerifiedCwd=" + Boolean(fallback.requireVerifiedCwd) }),
        h(SummaryRow, { label: "Target settings path", value: props.settingsPath }),
        h(SummaryRow, { label: "Selected save scope", value: props.scope || "not selected" }),
        h(SummaryRow, { label: "Selected project cwd", value: props.cwd })
      )
    );
  }

  function actionAvailable(item, action) {
    const info = item && item.actions ? item.actions[action] : null;
    if (!info) return { available: action === "refresh" || action === "inspect", reason: "action not advertised" };
    return info;
  }

  function WorkspaceActions(props) {
    const item = props.item;
    const taskRef = item.taskRef;
    const prompt = props.prompt || "";
    const promptActions = { send: true, "follow-up": true, steer: true };
    const preferred = ["inspect", "refresh", "send", "follow-up", "steer", "abort", "open", "attach", "stop", "clean"];
    const actions = Object.keys(item.actions || {}).sort(function (a, b) {
      const ai = preferred.indexOf(a);
      const bi = preferred.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi) || a.localeCompare(b);
    });
    const textActions = actions.filter(function (action) { return promptActions[action]; });
    const buttonActions = actions.filter(function (action) { return !promptActions[action]; });
    function label(action, info) {
      const base = action === "inspect" ? "detail" : action;
      if (info.available === false) return base + " (unavailable)";
      if (info.degraded) return base + " (degraded)";
      return base;
    }
    function reason(info) {
      return info.available === false ? (info.reason || "unavailable") : info.degraded ? "Degraded action" : "";
    }
    return h("div", { className: "mt-3 space-y-2" },
      h("div", { className: "flex flex-wrap gap-2" }, buttonActions.map(function (action) {
        const advertised = actionAvailable(item, action);
        const available = advertised.available !== false;
        const needsConfirm = action === "clean";
        return h(Button, {
          key: action,
          type: "button",
          variant: "outline",
          disabled: props.busy || !available,
          title: reason(advertised),
          onClick: function () { props.onAction(taskRef, action, needsConfirm ? { confirm: true } : {}); }
        }, label(action, advertised));
      })),
      textActions.length ? h("div", { className: "flex flex-col gap-2 md:flex-row" },
        h("input", {
          className: "min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm",
          placeholder: "Prompt for send/follow-up/steer",
          value: prompt,
          onChange: function (event) { props.onPrompt(taskRef, event.target.value); }
        }),
        h("div", { className: "flex flex-wrap gap-2" }, textActions.map(function (action) {
          const advertised = actionAvailable(item, action);
          const available = advertised.available !== false;
          return h(Button, {
            key: action,
            type: "button",
            variant: "outline",
            disabled: props.busy || !available || !prompt.trim(),
            title: reason(advertised),
            onClick: function () { props.onAction(taskRef, action, { prompt: prompt }); }
          }, label(action, advertised));
        }))
      ) : null,
      h("div", { className: "flex flex-wrap gap-2 text-xs text-muted-foreground" }, actions.map(function (action) {
        const info = item.actions[action] || {};
        return h("span", { key: action }, action + ": " + (info.available === false ? (info.reason || "unavailable") : (info.degraded ? "degraded" : "available")));
      }))
    );
  }

  function WorkspaceList(props) {
    const items = props.items || [];
    const counts = props.counts || {};
    const countRows = Object.keys(counts).sort().map(function (key) {
      return h(Badge, { key: key, variant: "outline", className: "border-border" }, key + ": " + counts[key]);
    });
    return h(Card, null,
      h(CardHeader, { className: "flex flex-row items-center justify-between gap-3" },
        h(CardTitle, null, "Workspaces"),
        h("div", { className: "flex flex-wrap gap-2" }, countRows)
      ),
      h(CardContent, { className: "space-y-3" },
        items.length === 0
          ? h("p", { className: "text-sm text-muted-foreground" }, "No Hermes Pi workspaces found for the current configuration.")
          : items.map(function (item) {
              const diagnostics = Array.isArray(item.diagnostics) ? item.diagnostics : [];
              return h("div", { key: item.taskRef || item.workspacePath, className: "rounded-lg border border-border p-3" },
                h("div", { className: "flex flex-wrap items-center justify-between gap-2" },
                  h("div", null,
                    h("div", { className: "font-medium" }, item.taskRef || "unknown task"),
                    h("div", { className: "break-all text-xs text-muted-foreground" }, item.workspacePath || "")
                  ),
                  h(Badge, { variant: "outline", className: statusClass(item.state) }, item.state || "unknown")
                ),
                h("div", { className: "mt-2 grid gap-2 text-xs text-muted-foreground md:grid-cols-3" },
                  h("span", null, "session: " + (item.sessionState || "unknown")),
                  h("span", null, "task: " + (item.taskState || "unknown")),
                  h("span", null, item.degraded ? "degraded" : "normal")
                ),
                item.stateReason ? h("p", { className: "mt-2 text-xs text-muted-foreground" }, item.stateReason) : null,
                diagnostics.length ? h("ul", { className: "mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground" }, diagnostics.slice(0, 3).map(function (diag, idx) {
                  return h("li", { key: idx }, diag.message || String(diag));
                })) : null,
                h(WorkspaceActions, { item: item, prompt: props.prompts[item.taskRef] || "", onPrompt: props.onPrompt, onAction: props.onAction, busy: props.busy })
              );
            })
      )
    );
  }

  function ConfigEditor(props) {
    return h(Card, null,
      h(CardHeader, null, h(CardTitle, null, "Config edit")),
      h(CardContent, { className: "space-y-3" },
        h("p", { className: "text-sm text-muted-foreground" }, "Edit shared Hermes Pi Workspaces config JSON. Select the save scope explicitly before validating or saving."),
        h("div", { className: "grid gap-3 md:grid-cols-2" },
          h("label", { className: "space-y-1 text-sm" },
            h("span", { className: "text-xs uppercase tracking-wide text-muted-foreground" }, "Save scope"),
            h("select", { className: "w-full rounded-md border border-input bg-background px-3 py-2", value: props.scope, onChange: function (event) { props.onScope(event.target.value); } },
              h("option", { value: "" }, "Choose scope…"),
              h("option", { value: "user" }, "User"),
              h("option", { value: "project" }, "Project")
            )
          ),
          h("label", { className: "space-y-1 text-sm" },
            h("span", { className: "text-xs uppercase tracking-wide text-muted-foreground" }, "Project cwd"),
            h("input", { className: "w-full rounded-md border border-input bg-background px-3 py-2", value: props.cwd, placeholder: "Required for project scope", onChange: function (event) { props.onCwd(event.target.value); } })
          )
        ),
        h("textarea", {
          className: "min-h-56 w-full rounded-md border border-input bg-background p-3 font-mono text-xs",
          value: props.value,
          onChange: function (event) { props.onChange(event.target.value); },
          spellCheck: false
        }),
        h("div", { className: "flex flex-wrap gap-2" },
          h(Button, { type: "button", variant: "outline", onClick: props.onValidate, disabled: props.busy || !props.canWrite }, "Validate"),
          h(Button, { type: "button", onClick: props.onSave, disabled: props.busy || !props.canWrite }, "Save")
        ),
        props.message ? h("p", { className: "text-sm text-muted-foreground" }, props.message) : null
      )
    );
  }

  function HermesPiWorkspacesPage() {
    const initial = { items: [], counts: {}, config: null, configDiagnostics: [] };
    const stateTuple = useState(initial);
    const data = stateTuple[0];
    const setData = stateTuple[1];
    const configTextTuple = useState("");
    const configText = configTextTuple[0];
    const setConfigText = configTextTuple[1];
    const busyTuple = useState(false);
    const busy = busyTuple[0];
    const setBusy = busyTuple[1];
    const messageTuple = useState("");
    const message = messageTuple[0];
    const setMessage = messageTuple[1];
    const scopeTuple = useState("");
    const saveScope = scopeTuple[0];
    const setSaveScope = scopeTuple[1];
    const cwdTuple = useState("");
    const saveCwd = cwdTuple[0];
    const setSaveCwd = cwdTuple[1];
    const settingsPathTuple = useState("");
    const settingsPath = settingsPathTuple[0];
    const setSettingsPath = settingsPathTuple[1];
    const promptsTuple = useState({});
    const prompts = promptsTuple[0];
    const setPrompts = promptsTuple[1];

    const load = function () {
      setBusy(true);
      setMessage("");
      const cfgQuery = query({ scope: saveScope || undefined, cwd: saveCwd || undefined });
      return Promise.all([fetchJSON("/status" + cfgQuery), fetchJSON("/config" + cfgQuery)])
        .then(function (responses) {
          const status = responses[0] && responses[0].data ? responses[0].data : initial;
          const cfg = responses[1] && responses[1].data ? responses[1].data : {};
          const payload = Object.assign({}, status, { config: cfg.config || status.config, configDiagnostics: cfg.diagnostics || status.configDiagnostics || [] });
          setData(payload);
          setConfigText(JSON.stringify(payload.config || {}, null, 2));
          setSettingsPath(cfg.settingsPath || "");
          setMessage("Loaded " + ((payload.items || []).length) + " workspace(s).");
        })
        .catch(function (err) { setMessage("Load failed: " + (err && err.message ? err.message : String(err))); })
        .finally(function () { setBusy(false); });
    };

    useEffect(function () { load(); }, []);

    const diagnostics = useMemo(function () {
      return Array.isArray(data.configDiagnostics) ? data.configDiagnostics : [];
    }, [data.configDiagnostics]);

    function configBody() {
      if (!saveScope) throw new Error("Choose user or project scope before validating or saving.");
      if (saveScope === "project" && !saveCwd.trim()) throw new Error("Project scope requires a cwd.");
      const config = JSON.parse(configText || "{}");
      return { scope: saveScope, cwd: saveCwd || undefined, config: config };
    }

    function validateConfig() {
      setBusy(true);
      setMessage("");
      let body;
      try { body = configBody(); } catch (err) {
        setBusy(false);
        setMessage(err.message || String(err));
        return;
      }
      fetchJSON("/config/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function () { setMessage("Config is valid for " + saveScope + " scope."); })
        .catch(function (err) { setMessage("Validate failed: " + (err && err.message ? err.message : String(err))); })
        .finally(function () { setBusy(false); });
    }

    function saveConfig() {
      setBusy(true);
      setMessage("");
      let body;
      try { body = configBody(); } catch (err) {
        setBusy(false);
        setMessage(err.message || String(err));
        return;
      }
      fetchJSON("/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (resp) {
          const target = resp && resp.data ? resp.data.settingsPath : "";
          setSettingsPath(target || settingsPath);
          setMessage("Config saved" + (target ? " to " + target : "") + ". Refreshing dashboard state.");
          return load();
        })
        .catch(function (err) { setMessage("Save failed: " + (err && err.message ? err.message : String(err))); })
        .finally(function () { setBusy(false); });
    }

    function setPrompt(taskRef, value) {
      setPrompts(Object.assign({}, prompts, Object.fromEntries([[taskRef, value]])));
    }

    function runAction(taskRef, action, payload) {
      setBusy(true);
      setMessage("");
      fetchJSON(actionRoutePrefix + encodeURIComponent(taskRef) + "/" + encodeURIComponent(action), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, payload || {}, { scope: saveScope || undefined, cwd: saveCwd || undefined })) })
        .then(function (resp) {
          setMessage(action + " completed for " + taskRef + (resp && resp.summary ? ": " + resp.summary : "."));
          return load();
        })
        .catch(function (err) { setMessage(action + " failed for " + taskRef + ": " + (err && err.message ? err.message : String(err))); })
        .finally(function () { setBusy(false); });
    }

    return h("div", { className: "space-y-4" },
      h("div", { className: "flex flex-wrap items-center justify-between gap-3" },
        h("div", null,
          h("h1", { className: "text-2xl font-semibold" }, "Hermes Pi Workspaces"),
          h("p", { className: "text-sm text-muted-foreground" }, "Workspace status, runtime state, controls, and shared configuration from hermes-pi-workspaces.")
        ),
        h(Button, { type: "button", onClick: load, disabled: busy }, busy ? "Refreshing…" : "Refresh")
      ),
      h(ConfigSummary, { config: data.config || {}, settingsPath: settingsPath, scope: saveScope, cwd: saveCwd }),
      diagnostics.length ? h(Card, null,
        h(CardHeader, null, h(CardTitle, null, "Config diagnostics")),
        h(CardContent, null, h("ul", { className: "list-disc space-y-1 pl-4 text-sm text-muted-foreground" }, diagnostics.slice(0, 8).map(function (diag, idx) {
          return h("li", { key: idx }, diag.message || JSON.stringify(diag));
        })))
      ) : null,
      h(WorkspaceList, { items: data.items || [], counts: data.counts || {}, prompts: prompts, onPrompt: setPrompt, onAction: runAction, busy: busy }),
      h(ConfigEditor, { value: configText, onChange: setConfigText, scope: saveScope, onScope: setSaveScope, cwd: saveCwd, onCwd: setSaveCwd, canWrite: Boolean(saveScope && (saveScope !== "project" || saveCwd.trim())), onValidate: validateConfig, onSave: saveConfig, busy: busy, message: message })
    );
  }

  window.__HERMES_PLUGINS__.register("hermes-pi-workspaces", HermesPiWorkspacesPage);
})();
