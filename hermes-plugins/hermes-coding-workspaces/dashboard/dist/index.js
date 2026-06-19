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
  const apiBase = "/api/plugins/hermes-coding-workspaces";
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
    const herdr = config.herdr || {};
    const harness = config.harness || {};
    return h(Card, null,
      h(CardHeader, null, h(CardTitle, null, "Effective configuration")),
      h(CardContent, { className: "grid gap-3 text-sm md:grid-cols-2" },
        h(SummaryRow, { label: "Workspace root", value: config.workspaceRoot }),
        h(SummaryRow, { label: "Project roots", value: projectRoots }),
        h(SummaryRow, { label: "Max discovery depth", value: config.maxDiscoveryDepth }),
        h(SummaryRow, { label: "Harness", value: (harness.label || harness.id || "pi") + " (" + (harness.command || (Array.isArray(harness.argv) ? harness.argv.join(" ") : config.piBin || "pi")) + ")" }),
        h(SummaryRow, { label: "Herdr communication", value: "enabled=" + Boolean(herdr.enabled !== false) + ", command=" + (herdr.bin || "herdr") + ", required=" + Boolean(herdr.require !== false) }),
        h(SummaryRow, { label: "Runtime broker", value: config.runtimeSelection || "herdr" }),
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
          ? h("p", { className: "text-sm text-muted-foreground" }, "No Hermes coding workspaces found for the current configuration.")
          : items.map(function (item) {
              const diagnostics = Array.isArray(item.diagnostics) ? item.diagnostics : [];
              return h("div", { key: item.taskRef || item.workspacePath, className: "rounded-lg border border-border p-3" },
                h("div", { className: "flex flex-wrap items-center justify-between gap-2" },
                  h("div", null,
                    h("div", { className: "font-medium" }, item.name || item.taskRef || "unknown task"),
                    item.name && item.taskRef ? h("div", { className: "text-xs text-muted-foreground" }, "Task ID: " + item.taskRef) : null,
                    h("div", { className: "break-all text-xs text-muted-foreground" }, item.workspacePath || "")
                  ),
                  h(Badge, { variant: "outline", className: statusClass(item.state) }, item.state || "unknown")
                ),
                h("div", { className: "mt-2 grid gap-2 text-xs text-muted-foreground md:grid-cols-3" },
                  h("span", null, "session: " + (item.sessionState || "unknown")),
                  h("span", null, "task: " + (item.taskState || "unknown")),
                  h("span", null, "harness: " + ((item.harness && (item.harness.label || item.harness.id)) || "unknown")),
                  h("span", null, "transport: " + (item.transport || "herdr") + " / " + (item.transportStatus || "unknown")),
                  h("span", null, "Herdr target: " + (item.herdrSendTarget || item.herdrPaneId || "not recorded")),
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

  const RESPONSE_ONLY_CONFIG_FIELDS = { diagnostics: true, configDiagnostics: true, config_diagnostics: true };

  function cleanStringArray(value) {
    const values = Array.isArray(value) ? value : String(value || "").split(/[\n,]/);
    return values.map(function (item) { return String(item || "").trim(); }).filter(Boolean);
  }

  function deepClone(value) {
    return value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
  }

  function getPath(source, path) {
    return String(path || "").split(".").reduce(function (current, part) {
      return current && typeof current === "object" ? current[part] : undefined;
    }, source);
  }

  function setPath(target, path, value) {
    const parts = String(path || "").split(".").filter(Boolean);
    let current = target;
    parts.forEach(function (part, idx) {
      if (idx === parts.length - 1) {
        current[part] = value;
      } else {
        current[part] = current[part] && typeof current[part] === "object" && !Array.isArray(current[part]) ? current[part] : {};
        current = current[part];
      }
    });
    return target;
  }

  function editorFields(editor) {
    const sections = editor && Array.isArray(editor.sections) ? editor.sections : [];
    return sections.reduce(function (fields, section) {
      return fields.concat(Array.isArray(section.fields) ? section.fields : []);
    }, []);
  }

  function stripResponseOnly(value) {
    if (Array.isArray(value)) return value.map(stripResponseOnly);
    if (!value || typeof value !== "object") return value;
    return Object.keys(value).reduce(function (result, key) {
      if (!RESPONSE_ONLY_CONFIG_FIELDS[key]) result[key] = stripResponseOnly(value[key]);
      return result;
    }, {});
  }

  function projectRootsText(value) {
    return Array.isArray(value) ? value.join("\n") : String(value || "");
  }

  function editableConfigFromBackend(config, editor) {
    const source = deepClone(config || (editor && editor.defaults) || {});
    if (source && Object.prototype.hasOwnProperty.call(source, "projectRoots")) {
      source.projectRoots = projectRootsText(source.projectRoots);
    }
    return source || {};
  }

  function sanitizedEditableConfig(input, editor) {
    const fields = editorFields(editor);
    if (!fields.length) {
      const fallback = stripResponseOnly(deepClone(input || {}));
      fallback.projectRoots = cleanStringArray(fallback.projectRoots);
      return fallback;
    }
    return fields.reduce(function (result, field) {
      const path = field.path;
      let value = getPath(input, path);
      if (path === "projectRoots") value = cleanStringArray(value);
      if (field.control === "number" && value !== "" && value !== undefined && value !== null) value = Number(value);
      if (field.blankAsNull && String(value || "").trim() === "") value = null;
      if (field.omitWhenBlank && String(value || "").trim() === "") return result;
      if (field.omitWhenDefault && String(value == null ? "" : value).trim() === String(field.defaultValue == null ? "" : field.defaultValue).trim()) return result;
      setPath(result, path, value);
      return result;
    }, {});
  }

  function validateEditorScope(scope, cwd) {
    const errors = [];
    if (!scope) errors.push("Choose user or project scope before validating or saving.");
    if (scope === "project" && !String(cwd || "").trim()) errors.push("Project scope requires a cwd.");
    return errors;
  }

  function FieldLabel(props) {
    return h("span", { className: "text-xs uppercase tracking-wide text-muted-foreground" }, props.children);
  }

  function TextField(props) {
    return h("label", { className: "space-y-1 text-sm" },
      h(FieldLabel, null, props.label),
      h("input", { className: "w-full rounded-md border border-input bg-background px-3 py-2", value: props.value == null ? "" : props.value, placeholder: props.placeholder || "", onChange: function (event) { props.onChange(event.target.value); } }),
      props.help ? h("p", { className: "text-xs text-muted-foreground" }, props.help) : null
    );
  }

  function NumberField(props) {
    return h("label", { className: "space-y-1 text-sm" },
      h(FieldLabel, null, props.label),
      h("input", { type: "number", min: props.min, className: "w-full rounded-md border border-input bg-background px-3 py-2", value: props.value, placeholder: props.placeholder || "", onChange: function (event) { props.onChange(event.target.value === "" ? "" : Number(event.target.value)); } })
    );
  }

  function CheckboxField(props) {
    return h("label", { className: "flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm" },
      h("input", { type: "checkbox", checked: Boolean(props.checked), onChange: function (event) { props.onChange(event.target.checked); } }),
      h("span", null, props.label)
    );
  }

  function ConfigSection(props) {
    const detailsProps = { className: "rounded-lg border border-border p-3" };
    if (props.defaultOpen === true) detailsProps.defaultOpen = true;
    return h("details", detailsProps,
      h("summary", { className: "cursor-pointer space-y-1" },
        h("div", { className: "font-medium" }, props.title),
        props.description ? h("p", { className: "text-xs text-muted-foreground" }, props.description) : null
      ),
      h("div", { className: "mt-3 space-y-3" }, props.children)
    );
  }

  function ConfigEditor(props) {
    const editor = props.editor || {};
    const config = props.config || {};
    const preview = JSON.stringify(sanitizedEditableConfig(config, editor), null, 2);
    function updatePath(path, value) {
      const next = deepClone(config || {});
      setPath(next, path, value);
      props.onChange(next);
    }
    function renderField(field) {
      const path = field.path;
      const value = getPath(config, path);
      if (field.control === "checkbox") {
        return h(CheckboxField, { key: path, label: field.label, checked: value === true, onChange: function (next) { updatePath(path, next); } });
      }
      if (field.control === "select") {
        return h("label", { key: path, className: "space-y-1 text-sm" },
          h(FieldLabel, null, field.label),
          h("select", { className: "w-full rounded-md border border-input bg-background px-3 py-2", value: value == null ? "" : value, onChange: function (event) { updatePath(path, event.target.value); } },
            (field.options || []).map(function (option) {
              return h("option", { key: option.value, value: option.value }, option.label || option.value);
            })
          )
        );
      }
      if (field.control === "textarea") {
        return h("label", { key: path, className: "space-y-1 text-sm" },
          h(FieldLabel, null, field.label),
          h("textarea", { rows: field.rows || 4, className: "min-h-32 w-full rounded-md border border-input bg-background p-3 font-mono text-xs", value: path === "projectRoots" ? projectRootsText(value) : (value == null ? "" : value), placeholder: field.placeholder || "", onChange: function (event) { updatePath(path, event.target.value); }, spellCheck: false }),
          field.help ? h("p", { className: "text-xs text-muted-foreground" }, field.help) : null
        );
      }
      if (field.control === "number") {
        return h(NumberField, { key: path, label: field.label, value: value == null ? "" : value, min: field.min, placeholder: field.placeholder || "", onChange: function (next) { updatePath(path, next); } });
      }
      return h(TextField, { key: path, label: field.label, value: value == null ? "" : value, placeholder: field.placeholder || "", help: field.help, onChange: function (next) { updatePath(path, next); } });
    }
    function renderSection(section, sectionIndex) {
      const fields = Array.isArray(section.fields) ? section.fields : [];
      const primary = fields.filter(function (field) { return field.control !== "checkbox" && field.control !== "textarea"; });
      const textareas = fields.filter(function (field) { return field.control === "textarea"; });
      const checks = fields.filter(function (field) { return field.control === "checkbox"; });
      return h(ConfigSection, { key: section.title || sectionIndex, title: section.title || "Config", description: section.description || "", defaultOpen: section.defaultOpen },
        primary.length ? h("div", { className: "grid gap-3 md:grid-cols-2" }, primary.map(renderField)) : null,
        textareas.map(renderField),
        checks.length ? h("div", { className: "grid gap-2 md:grid-cols-2" }, checks.map(renderField)) : null
      );
    }
    const sections = editor.sections || [];
    const primarySections = sections.filter(function (section) { return !section.advanced; });
    const advancedSections = sections.filter(function (section) { return section.advanced; });
    return h(Card, null,
      h(CardHeader, null, h(CardTitle, null, "Config edit")),
      h(CardContent, { className: "space-y-4" },
        h("p", { className: "text-sm text-muted-foreground" }, "Edit Hermes Coding Workspaces settings with backend-provided fields. Backend validation is the source of truth; diagnostics are read-only and stripped from the saved payload."),
        h("div", { className: "grid gap-3 md:grid-cols-2" },
          h("label", { className: "space-y-1 text-sm" },
            h(FieldLabel, null, "Save scope"),
            h("select", { className: "w-full rounded-md border border-input bg-background px-3 py-2", value: props.scope, onChange: function (event) { props.onScope(event.target.value); } },
              h("option", { value: "" }, "Choose scope…"),
              h("option", { value: "user" }, "User"),
              h("option", { value: "project" }, "Project")
            )
          ),
          h(TextField, { label: "Project cwd", value: props.cwd, placeholder: "Required for project scope", onChange: props.onCwd })
        ),
        props.errors && props.errors.length ? h("div", { className: "rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" },
          h("div", { className: "font-medium" }, "Fix these config errors"),
          h("ul", { className: "mt-2 list-disc space-y-1 pl-4" }, props.errors.map(function (err, idx) { return h("li", { key: idx }, err); }))
        ) : null,
        primarySections.map(renderSection),
        advancedSections.length ? h("details", { className: "rounded-lg border border-border p-3" },
          h("summary", { className: "cursor-pointer text-sm font-medium" }, "Advanced settings"),
          h("div", { className: "mt-3 space-y-4" }, advancedSections.map(renderSection))
        ) : null,
        h("details", { className: "rounded-lg border border-border p-3" },
          h("summary", { className: "cursor-pointer text-sm font-medium" }, "Sanitized JSON payload preview"),
          h("textarea", { className: "mt-3 min-h-48 w-full rounded-md border border-input bg-background p-3 font-mono text-xs", value: preview, readOnly: true, spellCheck: false })
        ),
        h("div", { className: "flex flex-wrap gap-2" },
          h(Button, { type: "button", variant: "outline", onClick: props.onValidate, disabled: props.busy || !props.canWrite }, "Validate"),
          h(Button, { type: "button", onClick: props.onSave, disabled: props.busy || !props.canWrite }, "Save")
        ),
        props.message ? h("p", { className: "text-sm text-muted-foreground" }, props.message) : null
      )
    );
  }

  function HermesCodingWorkspacesPage() {
    const initial = { items: [], counts: {}, config: null, configDiagnostics: [] };
    const stateTuple = useState(initial);
    const data = stateTuple[0];
    const setData = stateTuple[1];
    const configDraftTuple = useState({});
    const configDraft = configDraftTuple[0];
    const setConfigDraft = configDraftTuple[1];
    const configEditorTuple = useState({ sections: [], defaults: {} });
    const configEditor = configEditorTuple[0];
    const setConfigEditor = configEditorTuple[1];
    const editorErrorsTuple = useState([]);
    const editorErrors = editorErrorsTuple[0];
    const setEditorErrors = editorErrorsTuple[1];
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
          const editor = cfg.editor || { sections: [], defaults: {} };
          const payload = Object.assign({}, status, { config: cfg.config || status.config, configDiagnostics: cfg.diagnostics || status.configDiagnostics || [] });
          setData(payload);
          setConfigEditor(editor);
          setConfigDraft(editableConfigFromBackend(payload.config || {}, editor));
          setEditorErrors([]);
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
      const errors = validateEditorScope(saveScope, saveCwd);
      setEditorErrors(errors);
      if (errors.length) throw new Error(errors[0]);
      return { scope: saveScope, cwd: saveCwd || undefined, config: sanitizedEditableConfig(configDraft, configEditor) };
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
          h("h1", { className: "text-2xl font-semibold" }, "Hermes Coding Workspaces"),
          h("p", { className: "text-sm text-muted-foreground" }, "Herdr-backed coding workspace status, selected harness state, controls, and shared configuration from hermes-coding-workspaces.")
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
      h(ConfigEditor, { config: configDraft, editor: configEditor, onChange: setConfigDraft, errors: editorErrors, scope: saveScope, onScope: setSaveScope, cwd: saveCwd, onCwd: setSaveCwd, canWrite: Boolean(saveScope && (saveScope !== "project" || saveCwd.trim())), onValidate: validateConfig, onSave: saveConfig, busy: busy, message: message })
    );
  }

  window.__HERMES_PLUGINS__.register("hermes-coding-workspaces", HermesCodingWorkspacesPage);
})();
