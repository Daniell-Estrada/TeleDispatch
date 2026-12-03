const tg = window.Telegram.WebApp;
tg.ready();
tg.expand();

const applyTheme = () => {
  document.documentElement.dataset.theme = tg.colorScheme === "dark" ? "dark" : "light";
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (tg.isVersionAtLeast?.("6.1")) {
    tg.setHeaderColor(bg);
    tg.setBackgroundColor(bg);
  }
};
applyTheme();
tg.onEvent?.("themeChanged", applyTheme);

const $head = document.getElementById("head");
const $view = document.getElementById("view");
const $tabs = document.getElementById("tabs");
const $toast = document.getElementById("toast");

const ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  board: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-2-.8 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0 2.7 2.7 0 0 1-4 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>',
  bike: '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5"/>',
  box: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4M12 2v13"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  note: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  nav: '<path d="M3 11 22 2l-9 19-2-8-8-2z"/>',
  map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15M9 3.236v15"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
};
const icon = (name, size = "") => `<svg class="i ${size}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const STATES = {
  received: { label: "Recibido", tone: "blue" },
  in_preparation: { label: "En preparación", tone: "amber" },
  ready_for_pickup: { label: "Listo para recoger", tone: "teal" },
  assigned: { label: "Asignado", tone: "blue" },
  on_the_way: { label: "En camino", tone: "orange" },
  delivered: { label: "Entregado", tone: "green" },
  cancelled: { label: "Cancelado", tone: "red" },
};
const FLOW = ["received", "in_preparation", "ready_for_pickup", "assigned", "on_the_way", "delivered"];
const ROLES = { admin: "Administrador", employee: "Empleado", driver: "Domiciliario" };
const AVAILABILITY = { available: "Disponible", busy: "Ocupado", offline: "Fuera de línea" };
const PAYMENTS = ["Efectivo", "Transferencia", "Datáfono"];

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (value) => `$${Number(value).toLocaleString("es-CO")}`;
const tone = (state) => `tone-${STATES[state]?.tone ?? "blue"}`;
const chip = (state) => `<span class="chip ${tone(state)}">${STATES[state]?.label ?? esc(state)}</span>`;
const driverName = (driver) => `Domiciliario ${driver.telegram_id}`;
const clock = () => new Date().toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
const mapsUrl = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

function steps(state) {
  if (state === "cancelled") return "";
  const at = FLOW.indexOf(state);
  return `<div class="steps ${tone(state)}" role="img" aria-label="Paso ${at + 1} de ${FLOW.length}: ${STATES[state].label}">
    ${FLOW.map((_, i) => `<i class="${i <= at ? "on" : ""}"></i>`).join("")}</div>`;
}

async function api(path, body = {}) {
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { Authorization: `tma ${tg.initData}`, "Content-Type": "application/json", "X-Request-Id": crypto.randomUUID() },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
  }
  const data = await response.json().catch(() => ({ error: "Respuesta no válida del servidor." }));
  if (!response.ok) throw new Error(data.error || "Ocurrió un error.");
  return data;
}

let toastTimer;
function toast(message, kind = "ok") {
  $toast.innerHTML = `${icon(kind === "error" ? "alert" : "check", "sm")}<span>${esc(message)}</span>`;
  $toast.className = kind;
  $toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($toast.hidden = true), 3800);
  tg.HapticFeedback?.notificationOccurred(kind === "error" ? "error" : "success");
}

const ask = (message) =>
  new Promise((resolve) => (tg.isVersionAtLeast?.("6.2") ? tg.showConfirm(message, resolve) : resolve(window.confirm(message))));

function empty(name, title, text) {
  return `<div class="empty"><div class="badge">${icon(name, "lg")}</div><p class="title">${title}</p><p class="muted">${text}</p></div>`;
}

let me = { role: null, name: "", id: 0, bot: "" };
let handlers = {};
let refreshTimer;
const stack = [];

function show(title, subtitle, html, screenHandlers = {}, extra = "") {
  $head.hidden = !title;
  $head.innerHTML = `<div class="grow"><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</div>${extra}`;
  $view.innerHTML = `<div class="fade" style="display:grid;gap:14px">${html}</div>`;
  $view.setAttribute("aria-busy", "false");
  handlers = screenHandlers;
}

function every(ms, task) {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (document.visibilityState === "visible") task().catch(() => undefined);
  }, ms);
}

async function render() {
  clearInterval(refreshTimer);
  const [name, args] = stack.at(-1);
  if (stack.length > 1) tg.BackButton.show();
  else tg.BackButton.hide();
  drawTabs(stack[0][0]);
  const loading = setTimeout(() => {
    $view.setAttribute("aria-busy", "true");
    $view.innerHTML = `<div class="skeleton"><i></i><i></i><i></i></div>`;
  }, 150);
  try {
    await SCREENS[name](...args);
  } catch (error) {
    show("Algo salió mal", "", `<div class="card">${empty("alert", "No pudimos cargar esta sección", esc(error.message))}<button class="btn block" data-act="retry">${icon("refresh", "sm")} Reintentar</button></div>`, {
      retry: () => render(),
    });
  } finally {
    clearTimeout(loading);
  }
}
const go = (name, ...args) => {
  stack.push([name, args]);
  window.scrollTo(0, 0);
  return render();
};
const root = (name, ...args) => {
  stack.length = 0;
  return go(name, ...args);
};
tg.BackButton.onClick(() => {
  stack.pop();
  render();
});

const TABS = {
  admin: [["home", "home", "Inicio"], ["dispatch", "board", "Despacho"], ["newOrder", "plus", "Nuevo", true], ["reports", "chart", "Reportes"], ["more", "grid", "Más"]],
  employee: [["home", "home", "Inicio"], ["dispatch", "board", "Despacho"], ["newOrder", "plus", "Nuevo", true]],
};
function drawTabs(current) {
  const tabs = TABS[me.role];
  document.body.classList.toggle("has-tabs", Boolean(tabs));
  if (!tabs) return;
  $tabs.innerHTML = tabs
    .map(([key, name, label, main]) => `<button class="${main ? "main" : ""}" data-tab="${key}" ${key === current ? 'aria-current="page"' : ""}>${icon(name)}<span>${label}</span></button>`)
    .join("");
}
$tabs.addEventListener("click", (event) => {
  const button = event.target.closest("[data-tab]");
  if (!button) return;
  tg.HapticFeedback?.selectionChanged();
  root(button.dataset.tab);
});

async function run(button, action) {
  button?.setAttribute("aria-busy", "true");
  try {
    await action();
  } catch (error) {
    toast(error.message, "error");
  } finally {
    button?.removeAttribute("aria-busy");
  }
}

$view.addEventListener("click", (event) => {
  const target = event.target.closest("[data-act]");
  if (!target || target.tagName === "FORM") return;
  const handler = handlers[target.dataset.act];
  if (handler) handler(target, target.dataset);
});
$view.addEventListener("change", (event) => {
  const target = event.target.closest("[data-change]");
  if (target) handlers[target.dataset.change]?.(target);
});
$view.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  run(form.querySelector("button[type=submit]"), () => handlers[form.dataset.act]?.(Object.fromEntries(new FormData(form)), form));
});

async function welcome() {
  show(
    "",
    "",
    `<div class="hero"><img src="/icon.png" alt=""><h1>TeleDispatch</h1><p class="muted">Pedidos, despacho y entregas desde Telegram.</p></div>
     <div class="list">
       <button class="list-row" data-act="open" data-screen="customer"><span class="badge-icon tone-orange">${icon("key")}</span>
         <span class="grow"><span class="title" style="font-size:16px">Tengo un código de pedido</span><br><span class="muted">Confirma tu pedido y sigue su estado</span></span>${icon("chevron", "sm chev")}</button>
       <button class="list-row" data-act="open" data-screen="register"><span class="badge-icon">${icon("store")}</span>
         <span class="grow"><span class="title" style="font-size:16px">Registrar mi negocio</span><br><span class="muted">Empieza a gestionar tus domicilios</span></span>${icon("chevron", "sm chev")}</button>
     </div>
     <div class="card flat">
       <div class="row">${icon("user")}<p class="title grow">¿Trabajas con un negocio?</p></div>
       <p class="muted">Comparte tu id de Telegram con el administrador para que te vincule como empleado o domiciliario.</p>
       <div class="code">${me.id}</div>
       <button class="btn soft" data-act="copy">${icon("copy", "sm")} Copiar mi id</button>
     </div>`,
    {
      open: (_, data) => go(data.screen),
      copy: () => copyText(String(me.id), "Id copiado."),
    },
  );
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Mantén presionado el texto para copiarlo.");
  }
}

async function register() {
  show(
    "Registrar negocio",
    "Quedarás como administrador",
    `<form class="card" data-act="create">
       <label class="field"><span>Nombre del negocio</span><input name="name" required maxlength="200" autocomplete="organization"></label>
       <label class="field"><span>Dirección</span><input name="address" required maxlength="200" autocomplete="street-address"></label>
       <label class="field"><span>Contacto para clientes</span><input name="contact" required maxlength="200"><small>Teléfono o usuario de Telegram</small></label>
       <button class="btn block accent" type="submit">Crear negocio</button>
     </form>`,
    {
      create: async (form) => {
        await api("/api/business/create", form);
        me = await api("/api/me");
        toast(`Negocio "${form.name}" creado. Eres su administrador.`);
        await root("home");
      },
    },
  );
}

async function home() {
  const { orders, drivers } = await api("/api/dispatch");
  const count = (...states) => orders.filter((order) => states.includes(order.state)).length;
  const kpis = [
    ["prep", "Por preparar", count("received", "in_preparation"), "amber"],
    ["ready", "Por asignar", count("ready_for_pickup"), "teal"],
    ["route", "En ruta", count("assigned", "on_the_way"), "orange"],
  ];
  const shortcuts =
    me.role === "admin"
      ? `<p class="section-title">Configuración</p><div class="list">${moreRows()}</div>`
      : "";
  show(
    `Hola${me.name ? `, ${esc(me.name)}` : ""}`,
    `${ROLES[me.role]} · <span class="updated">${clock()}</span>`,
    `<div class="kpis">
       ${kpis.map(([filter, label, value, t]) => `<button class="kpi tone-${t}" data-act="board" data-filter="${filter}"><strong>${value}</strong><span><i class="dot"></i>${label}</span></button>`).join("")}
       <div class="kpi" style="cursor:default"><strong>${drivers.length}</strong><span>Domiciliarios activos</span></div>
     </div>
     <button class="btn block accent" data-act="new">${icon("plus")} Registrar pedido</button>
     <p class="section-title">Pedidos activos</p>
     ${orders.length ? orders.slice(0, 3).map(orderSummary).join("") : `<div class="card flat">${empty("box", "Sin pedidos activos", "Los pedidos nuevos aparecerán aquí.")}</div>`}
     ${orders.length > 3 ? `<button class="btn soft" data-act="board" data-filter="all">Ver los ${orders.length} pedidos ${icon("arrow", "sm")}</button>` : ""}
     ${shortcuts}`,
    {
      board: (_, data) => root("dispatch", data.filter),
      new: () => root("newOrder"),
      open: (_, data) => go(data.screen),
      order: () => root("dispatch"),
    },
  );
  every(30000, home);
}

function orderSummary(order) {
  return `<button class="card order ${tone(order.state)}" data-act="order" style="text-align:left;font:inherit;color:inherit;cursor:pointer">
    <div class="row between"><span class="title">${esc(order.items)}</span>${chip(order.state)}</div>
    ${steps(order.state)}
    <div class="meta"><div>${icon("pin")}<span>${esc(order.address)}</span></div></div>
  </button>`;
}

function moreRows() {
  return [
    ["zones", "pin", "Zonas y tarifas", "Cobertura y precio del domicilio", "teal"],
    ["staff", "users", "Personal", "Empleados y domiciliarios", "blue"],
    ["business", "store", "Mi negocio", "Datos, horario y avisos al cliente", "orange"],
  ]
    .map(([screen, name, label, help, t]) => `<button class="list-row" data-act="open" data-screen="${screen}">
      <span class="badge-icon tone-${t}">${icon(name)}</span>
      <span class="grow"><span class="title" style="font-size:16px">${label}</span><br><span class="muted">${help}</span></span>${icon("chevron", "sm chev")}</button>`)
    .join("");
}

async function more() {
  show("Más", "Configuración del negocio", `<div class="list">${moreRows()}</div>`, { open: (_, data) => go(data.screen) });
}

async function business() {
  const data = await api("/api/business");
  show(
    "Mi negocio",
    "Lo que ven tus clientes y tu equipo",
    `<form class="card" data-act="save">
       <fieldset><legend>Datos</legend>
         <label class="field"><span>Nombre</span><input name="name" value="${esc(data.name)}" required></label>
         <label class="field"><span>Dirección</span><input name="address" value="${esc(data.address)}" required></label>
         <label class="field"><span>Contacto</span><input name="phone" value="${esc(data.phone ?? "")}"></label>
       </fieldset>
       <fieldset><legend>Operación</legend>
         <label class="field"><span>Horario de atención</span><input name="hours" value="${esc(data.hours === "-" ? "" : data.hours)}" placeholder="lun-vie 08:00-18:00, sab 09:00-13:00"><small>Días y horas separados por comas</small></label>
         <label class="field"><span>Hora límite de pedidos</span><input name="orderCutoffTime" type="time" value="${esc(data.orderCutoffTime ?? "")}"></label>
         <label class="switch"><span><strong>Avisos al cliente</strong><br><span class="muted">Le escribimos cada cambio de estado de su pedido</span></span>
           <input type="checkbox" role="switch" name="customerStatusEnabled" ${data.customerStatusEnabled ? "checked" : ""}></label>
       </fieldset>
       <button class="btn block" type="submit">Guardar cambios</button>
     </form>`,
    {
      save: async (form) => {
        const changes = {};
        for (const key of ["name", "address", "phone", "hours", "orderCutoffTime"]) {
          const current = key === "hours" && data.hours === "-" ? "" : (data[key] ?? "");
          if (form[key] !== current && form[key] !== "") changes[key] = form[key];
        }
        const enabled = form.customerStatusEnabled === "on";
        if (enabled !== data.customerStatusEnabled) changes.customerStatusEnabled = enabled;
        if (Object.keys(changes).length === 0) return toast("No hay cambios para guardar.");
        await api("/api/business/update", changes);
        toast("Cambios guardados.");
        await render();
      },
    },
  );
}

function zonesView(zones) {
  const cards = zones
    .map(
      (zone) => `<div class="card">
      <div class="row between"><div class="grow"><p class="title">${esc(zone.name)}</p>
        <p class="muted">${zone.fee === null ? "Sin tarifa: no recibe pedidos" : `Domicilio ${money(zone.fee)}${zone.conditions ? ` · ${esc(zone.conditions)}` : ""}`}</p></div>
        <span class="chip ${zone.active && zone.fee !== null ? "tone-green" : "tone-red"}">${zone.active ? (zone.fee === null ? "Sin cobertura" : "Activa") : "Inactiva"}</span></div>
      <details class="sheet"><summary>${icon("wallet", "sm")} Cambiar tarifa</summary>
        <form data-act="fee"><input type="hidden" name="zoneId" value="${zone.id}">
          <label class="field"><span>Tarifa</span><input name="fee" type="number" inputmode="numeric" min="0" step="100" required value="${zone.fee ?? ""}"></label>
          <label class="field"><span>Condiciones (opcional)</span><input name="conditions" value="${esc(zone.conditions ?? "")}"></label>
          <button class="btn" type="submit">Guardar tarifa</button></form></details>
      <details class="sheet"><summary>${icon("pin", "sm")} Renombrar</summary>
        <form data-act="rename"><input type="hidden" name="zoneId" value="${zone.id}">
          <input name="name" required value="${esc(zone.name)}" aria-label="Nuevo nombre"><button class="btn" type="submit">Guardar nombre</button></form></details>
      <button class="btn ${zone.active ? "danger" : "soft"}" data-act="toggle" data-zone="${zone.id}" data-active="${zone.active}">${zone.active ? "Desactivar zona" : "Activar zona"}</button>
    </div>`,
    )
    .join("");
  show(
    "Zonas y tarifas",
    `${zones.length} zona(s) · ${zones.filter((zone) => zone.active && zone.fee !== null).length} con cobertura`,
    `<form class="card" data-act="create">
       <p class="title">Nueva zona</p>
       <div class="row"><input name="name" required placeholder="Nombre" aria-label="Nombre de la zona" class="grow">
         <input name="fee" type="number" inputmode="numeric" min="0" step="100" required placeholder="Tarifa" aria-label="Tarifa" style="width:40%"></div>
       <button class="btn block" type="submit">${icon("plus", "sm")} Crear zona</button>
     </form>
     ${cards || `<div class="card flat">${empty("pin", "Aún no hay zonas", "Crea la primera para empezar a recibir pedidos.")}</div>`}`,
    {
      create: async (form) => {
        zonesView(await api("/api/zones/create", { name: form.name, fee: Number(form.fee) }));
        toast(`Zona "${form.name}" creada.`);
      },
      fee: async (form) => {
        zonesView(await api("/api/zones/fee", { zoneId: Number(form.zoneId), fee: Number(form.fee), conditions: form.conditions }));
        toast("Tarifa guardada.");
      },
      rename: async (form) => {
        zonesView(await api("/api/zones/rename", { zoneId: Number(form.zoneId), name: form.name }));
        toast("Nombre guardado.");
      },
      toggle: (button, data) =>
        run(button, async () => {
          const active = data.active !== "true";
          zonesView(await api("/api/zones/active", { zoneId: Number(data.zone), active }));
          toast(active ? "Zona activada." : "Zona desactivada: ya no admite pedidos.");
        }),
    },
  );
}
const zones = async () => zonesView(await api("/api/zones"));

function staffView(drivers) {
  show(
    "Personal",
    `${drivers.filter((driver) => driver.active).length} domiciliario(s) activo(s)`,
    `<form class="card" data-act="add">
       <p class="title">Vincular persona</p>
       <p class="muted">La persona abre este panel y te comparte su id de Telegram.</p>
       <label class="field"><span>Id de Telegram</span><input name="telegramId" inputmode="numeric" pattern="[0-9]+" required></label>
       <div class="options cols" role="radiogroup" aria-label="Rol" style="grid-template-columns:1fr 1fr">
         <label class="option"><input type="radio" name="role" value="driver" checked><span>${icon("bike", "sm")} Domiciliario</span></label>
         <label class="option"><input type="radio" name="role" value="employee"><span>${icon("user", "sm")} Empleado</span></label>
       </div>
       <button class="btn block" type="submit">Vincular</button>
     </form>
     <p class="section-title">Domiciliarios</p>
     ${
       drivers.length
         ? `<div class="list">${drivers
             .map(
               (driver) => `<div class="list-row" style="cursor:default">
              <span class="badge-icon ${driver.active ? "tone-green" : "tone-red"}">${icon("bike")}</span>
              <span class="grow"><span class="title" style="font-size:16px">${driverName(driver)}</span><br>
                <span class="muted">${driver.active ? "Activo" : "Inactivo"} · ${AVAILABILITY[driver.availability] ?? esc(driver.availability)}</span></span>
              <label class="switch" aria-label="${driver.active ? "Desactivar" : "Activar"} ${driverName(driver)}"><input type="checkbox" role="switch" data-change="toggle" data-driver="${driver.id}" ${driver.active ? "checked" : ""}></label>
            </div>`,
             )
             .join("")}</div>`
         : `<div class="card flat">${empty("bike", "Aún no hay domiciliarios", "Vincula el primero con su id de Telegram.")}</div>`
     }`,
    {
      add: async (form) => {
        staffView(await api("/api/staff/add", { telegramId: Number(form.telegramId), role: form.role }));
        toast(form.role === "driver" ? "Domiciliario vinculado." : "Empleado vinculado.");
      },
      toggle: (input) =>
        run(null, async () => {
          try {
            staffView(await api("/api/staff/driver-active", { driverId: Number(input.dataset.driver), active: input.checked }));
            toast(input.checked ? "Domiciliario activado." : "Domiciliario desactivado.");
          } catch (error) {
            input.checked = !input.checked;
            throw error;
          }
        }),
    },
  );
}
const staff = async () => staffView(await api("/api/staff/drivers"));

async function newOrder() {
  const zones = await api("/api/orders/zones");
  if (zones.length === 0) {
    return show("Nuevo pedido", "", `<div class="card flat">${empty("pin", "No hay zonas activas", "Un administrador debe configurarlas en Más › Zonas y tarifas.")}</div>`);
  }
  show(
    "Nuevo pedido",
    "Se guarda solo cuando confirmas",
    `<form data-act="submit" id="order-form">
       <div class="card"><fieldset><legend>Cliente</legend>
         <label class="field"><span>Nombre</span><input name="customerName" required maxlength="200" autocomplete="name"></label>
         <label class="field"><span>Teléfono</span><input name="customerPhone" type="tel" inputmode="tel" required maxlength="200" autocomplete="tel"><small>Si ya pidió antes, se reutiliza el cliente</small></label>
       </fieldset></div>
       <div class="card"><fieldset><legend>Pedido</legend>
         <label class="field"><span>Productos</span><textarea name="items" required rows="2" maxlength="200" placeholder="Ej: 2 hamburguesas, 1 gaseosa"></textarea></label>
         <label class="field"><span>Notas (opcional)</span><input name="notes" maxlength="200" placeholder="Ej: sin cebolla"></label>
       </fieldset></div>
       <div class="card"><fieldset><legend>Entrega</legend>
         <label class="field"><span>Dirección</span><input name="address" required maxlength="200" autocomplete="street-address"></label>
         <div class="field"><span>Zona</span><div class="options" role="radiogroup" aria-label="Zona">
           ${zones.map((zone) => `<label class="option"><input type="radio" name="zoneId" value="${zone.id}" required data-change="zone" ${zone.fee === null ? "disabled" : ""}><span>${esc(zone.name)}<span class="price">${zone.fee === null ? "sin cobertura" : money(zone.fee)}</span></span></label>`).join("")}
         </div></div>
       </fieldset></div>
       <div class="card"><fieldset><legend>Pago</legend>
         <div class="options cols" role="radiogroup" aria-label="Método de pago">
           ${PAYMENTS.map((method, i) => `<label class="option"><input type="radio" name="paymentMethod" value="${method}" ${i === 0 ? "checked" : ""}><span>${method}</span></label>`).join("")}
         </div>
       </fieldset></div>
       <div class="dock"><div class="total"><small>Domicilio</small><strong id="fee">—</strong></div>
         <button class="btn accent" type="submit">Registrar pedido</button></div>
     </form>`,
    {
      zone: (input) => {
        const zone = zones.find((candidate) => candidate.id === Number(input.value));
        document.getElementById("fee").textContent = money(zone.fee);
        tg.HapticFeedback?.selectionChanged();
      },
      submit: async (form) => {
        const zone = zones.find((candidate) => candidate.id === Number(form.zoneId));
        const summary = `${form.customerName} · ${form.customerPhone}\n${form.items}\n${form.address} (${zone.name})\nDomicilio ${money(zone.fee)} · ${form.paymentMethod}\n\n¿Registrar el pedido?`;
        if (!(await ask(summary))) return;
        const { order, code } = await api("/api/orders/create", { ...form, zoneId: Number(form.zoneId) });
        orderCreated(order, code);
      },
    },
  );
}

function orderCreated(order, code) {
  const message = `Tu pedido (${order.items}) fue registrado. Para confirmarlo abre @${me.bot}, toca "Abrir panel" y elige "Tengo un código de pedido". Tu código: ${code}`;
  show(
    "Pedido registrado",
    "",
    `<div class="card" style="text-align:center">
       <div class="success-mark">${icon("check", "lg")}</div>
       <p class="big">${esc(order.items)}</p>
       <p class="muted">Estado recibido · Domicilio ${money(order.fee)}</p>
     </div>
     <div class="card">
       <p class="title">Código para el cliente</p>
       <div class="code">${esc(code)}</div>
       <p class="muted">Con este código el cliente confirma el pedido y sigue su estado.</p>
       <div class="actions"><button class="btn" data-act="share">${icon("share", "sm")} Enviar al cliente</button><button class="btn soft" data-act="copy">${icon("copy", "sm")} Copiar</button></div>
     </div>
     <div class="actions"><button class="btn soft" data-act="again">${icon("plus", "sm")} Otro pedido</button><button class="btn soft" data-act="board">${icon("board", "sm")} Despacho</button></div>`,
    {
      share: () => tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(`https://t.me/${me.bot}`)}&text=${encodeURIComponent(message)}`),
      copy: () => copyText(code, "Código copiado."),
      again: () => root("newOrder"),
      board: () => root("dispatch"),
    },
  );
}

const FILTERS = {
  all: ["Todos", () => true],
  prep: ["Por preparar", (order) => order.state === "received" || order.state === "in_preparation"],
  ready: ["Por asignar", (order) => order.state === "ready_for_pickup"],
  route: ["En ruta", (order) => order.state === "assigned" || order.state === "on_the_way"],
};

function dispatchView(board, filter = "all") {
  const { orders, drivers } = board;
  const visible = orders.filter(FILTERS[filter][1]);
  const picker = (order) =>
    drivers.length
      ? `<details class="sheet"><summary>${icon("bike", "sm")} ${order.state === "assigned" ? "Reasignar domiciliario" : "Asignar domiciliario"}</summary>
          <form data-act="assign"><input type="hidden" name="orderId" value="${order.id}">
            <div class="options" role="radiogroup" aria-label="Domiciliario">${drivers
              .map((driver, i) => `<label class="option"><input type="radio" name="driverId" value="${driver.id}" ${driver.id === order.driver_id ? "disabled" : ""} ${i === 0 && driver.id !== order.driver_id ? "checked" : ""} required><span>${driverName(driver)}<span class="price">${driver.load} en camino</span></span></label>`)
              .join("")}</div>
            <button class="btn" type="submit">Confirmar asignación</button></form></details>`
      : `<p class="muted">${icon("alert", "sm")} No hay domiciliarios activos. Vincúlalos o actívalos en Más › Personal.</p>`;
  const cards = visible
    .map((order) => {
      const advance = { received: ["Pasar a preparación", "arrow"], in_preparation: ["Marcar listo para recoger", "check"] }[order.state];
      const assigned = drivers.find((driver) => driver.id === order.driver_id);
      return `<div class="card order ${tone(order.state)}">
        <div class="row between"><span class="title">${esc(order.items)}</span>${chip(order.state)}</div>
        ${steps(order.state)}
        <div class="meta">
          ${order.notes ? `<div>${icon("note")}<span>${esc(order.notes)}</span></div>` : ""}
          <div>${icon("pin")}<span>${esc(order.address)}</span></div>
          <div>${icon("wallet")}<span>${money(order.fee)} · ${esc(order.payment_method)}</span></div>
          ${assigned ? `<div>${icon("bike")}<span>${driverName(assigned)}</span></div>` : ""}
        </div>
        ${advance ? `<button class="btn block" data-act="advance" data-order="${order.id}">${icon(advance[1], "sm")} ${advance[0]}</button>` : ""}
        ${order.state === "ready_for_pickup" || order.state === "assigned" ? picker(order) : ""}
        <div class="actions"><button class="btn soft" data-act="map" data-address="${esc(order.address)}">${icon("map", "sm")} Mapa</button>
          <button class="btn danger" data-act="cancel" data-order="${order.id}">${icon("x", "sm")} Cancelar</button></div>
      </div>`;
    })
    .join("");
  show(
    "Despacho",
    `${orders.length} activo(s) · ${drivers.length} domiciliario(s) · <span class="updated">${clock()}</span>`,
    `<div class="segmented" role="toolbar" aria-label="Filtrar pedidos">${Object.entries(FILTERS)
       .map(([key, [label, match]]) => `<button data-act="filter" data-filter="${key}" aria-pressed="${key === filter}">${label} <span class="count">${orders.filter(match).length}</span></button>`)
       .join("")}</div>
     ${cards || `<div class="card flat">${empty("board", filter === "all" ? "No hay pedidos activos" : "Nada en esta etapa", "Los pedidos registrados aparecen aquí.")}</div>`}`,
    {
      filter: (_, data) => {
        stack[stack.length - 1][1] = [data.filter];
        tg.HapticFeedback?.selectionChanged();
        dispatchView(board, data.filter);
      },
      map: (_, data) => tg.openLink(mapsUrl(data.address)),
      advance: (button, data) =>
        run(button, async () => {
          const next = await api("/api/dispatch/advance", { orderId: Number(data.order) });
          dispatchView(next, filter);
          const order = next.orders.find((candidate) => candidate.id === Number(data.order));
          toast(`${order?.items ?? "Pedido"}: ${STATES[order?.state]?.label.toLowerCase() ?? "actualizado"}.`);
        }),
      cancel: (button, data) =>
        run(button, async () => {
          const items = orders.find((order) => order.id === Number(data.order))?.items ?? "este pedido";
          if (!(await ask(`¿Cancelar el pedido de ${items}? Esta acción no se puede deshacer.`))) return;
          dispatchView(await api("/api/dispatch/cancel", { orderId: Number(data.order), confirmed: true }), filter);
          toast(`Pedido cancelado: ${items}.`);
        }),
      assign: async (form) => {
        const driver = drivers.find((candidate) => candidate.id === Number(form.driverId));
        const items = orders.find((order) => order.id === Number(form.orderId))?.items ?? "este pedido";
        if (!(await ask(`¿Asignar el pedido de ${items} a ${driverName(driver)}?`))) return;
        const result = await api("/api/dispatch/assign", { orderId: Number(form.orderId), driverId: Number(form.driverId), confirmed: true });
        dispatchView(result, filter);
        toast(
          result.notified ? `Pedido asignado: ${items}. Le avisamos al domiciliario.` : `Pedido asignado: ${items}, pero no pudimos avisar al domiciliario. Escríbele directamente.`,
          result.notified ? "ok" : "error",
        );
      },
    },
  );
}
async function dispatch(filter = "all") {
  const load = async () => {
    if (!document.querySelector("details[open]")) dispatchView(await api("/api/dispatch"), stack.at(-1)[1][0] ?? filter);
  };
  dispatchView(await api("/api/dispatch"), filter);
  every(30000, load);
}

function deliveriesView(orders) {
  show(
    "Mis entregas",
    `${orders.length ? `${orders.length} pedido(s) asignado(s)` : "Sin pedidos por ahora"} · <span class="updated">${clock()}</span>`,
    orders.length
      ? orders
          .map(
            (order) => `<div class="card order ${tone(order.state)}">
        <div class="row between"><span class="title">${esc(order.items)}</span>${chip(order.state)}</div>
        ${steps(order.state)}
        <p class="address">${esc(order.address)}</p>
        <div class="meta">
          ${order.notes ? `<div>${icon("note")}<span>${esc(order.notes)}</span></div>` : ""}
          <div>${icon("wallet")}<span>Domicilio ${money(order.fee)} · ${esc(order.payment_method)}</span></div>
        </div>
        ${order.state === "assigned" ? `<button class="btn block accent" data-act="state" data-order="${order.id}" data-state="on_the_way">${icon("nav", "sm")} Salí a entregar</button>` : ""}
        ${order.state === "on_the_way" ? `<button class="btn block" data-act="state" data-order="${order.id}" data-state="delivered" style="background:var(--success);color:#fff">${icon("check", "sm")} Marcar entregado</button>` : ""}
        <button class="btn soft" data-act="map" data-address="${esc(order.address)}">${icon("map", "sm")} Abrir en mapas</button>
        <details class="sheet"><summary>${icon("note", "sm")} Reportar novedad</summary>
          <form data-act="note"><input type="hidden" name="orderId" value="${order.id}">
            <textarea name="note" required rows="2" maxlength="200" placeholder="Ej: el cliente no responde" aria-label="Novedad"></textarea>
            <button class="btn" type="submit">Enviar novedad</button></form></details>
      </div>`,
          )
          .join("")
      : `<div class="card flat">${empty("bike", "No tienes pedidos asignados", "Cuando te asignen un pedido te avisaremos por el chat y aparecerá aquí.")}</div>`,
    {
      map: (_, data) => tg.openLink(mapsUrl(data.address)),
      state: (button, data) =>
        run(button, async () => {
          const items = orders.find((order) => order.id === Number(data.order))?.items ?? "este pedido";
          const label = data.state === "on_the_way" ? "¿Saliste a entregar" : "¿Entregaste";
          if (!(await ask(`${label} ${items}?`))) return;
          deliveriesView(await api("/api/deliveries/state", { orderId: Number(data.order), state: data.state }));
          toast(data.state === "on_the_way" ? `En camino: ${items}.` : `Entregado: ${items}. ¡Buen trabajo!`);
        }),
      note: async (form) => {
        deliveriesView(await api("/api/deliveries/note", { orderId: Number(form.orderId), note: form.note }));
        toast("Novedad registrada.");
      },
    },
    `<button class="btn icon soft" data-refresh aria-label="Actualizar">${icon("refresh", "sm")}</button>`,
  );
}
async function deliveries() {
  const load = async () => {
    if (!document.querySelector("details[open]")) deliveriesView(await api("/api/deliveries"));
  };
  deliveriesView(await api("/api/deliveries"));
  every(30000, load);
}
$head.addEventListener("click", (event) => {
  if (event.target.closest("[data-refresh]")) render();
});

async function reports(filter = {}) {
  const data = await api("/api/reports", filter);
  const driverLabel = (id) => (id === null ? "Sin asignar" : driverName(data.drivers.find((d) => d.id === id) ?? { telegram_id: id }));
  const option = (value, label, selected) => `<option value="${value}" ${String(selected) === String(value) ? "selected" : ""}>${esc(label)}</option>`;
  const active = ["from", "state", "driverId", "zoneId"].filter((key) => filter[key] !== undefined).length;
  const max = Math.max(1, ...data.byState.map((row) => row.count), ...data.byDriver.map((row) => row.count));
  const bar = (label, count, t) => `<div class="bar ${t}"><span>${esc(label)}</span><b>${count}</b><div class="track"><div class="fill" style="width:${(count / max) * 100}%"></div></div></div>`;
  show(
    "Reportes",
    `${data.orders.length} pedido(s)${active ? ` · ${active} filtro(s)` : ""}`,
    `<details class="card" ${active ? "open" : ""}><summary class="row between" style="list-style:none;cursor:pointer;min-height:32px"><span class="title">Filtros</span>${active ? `<span class="chip">${active}</span>` : icon("chevron", "sm")}</summary>
       <form data-act="filter" style="margin-top:12px">
         <div class="row"><label class="field grow"><span>Desde</span><input type="date" name="from" value="${esc(filter.from ?? "")}"></label>
           <label class="field grow"><span>Hasta</span><input type="date" name="to" value="${esc(filter.to ?? "")}"></label></div>
         <label class="field"><span>Estado</span><select name="state">${option("", "Todos")}${Object.entries(STATES).map(([key, s]) => option(key, s.label, filter.state)).join("")}</select></label>
         <label class="field"><span>Domiciliario</span><select name="driverId">${option("", "Todos")}${data.drivers.map((d) => option(d.id, driverName(d), filter.driverId)).join("")}</select></label>
         <label class="field"><span>Zona</span><select name="zoneId">${option("", "Todas")}${data.zones.map((z) => option(z.id, z.name, filter.zoneId)).join("")}</select></label>
         <div class="actions"><button class="btn" type="submit">Aplicar</button><button class="btn soft" type="button" data-act="clear">Quitar filtros</button></div>
       </form></details>
     <div class="card"><p class="title">Por estado</p><div class="bars">${data.byState.map((row) => bar(STATES[row.state].label, row.count, tone(row.state))).join("") || `<p class="muted">Sin datos</p>`}</div></div>
     <div class="card"><p class="title">Por domiciliario</p><div class="bars">${data.byDriver.map((row) => bar(driverLabel(row.driver_id), row.count, "tone-blue")).join("") || `<p class="muted">Sin datos</p>`}</div></div>
     <p class="section-title">Pedidos</p>
     ${
       data.orders.length
         ? `<div class="list">${data.orders
             .slice(-50)
             .reverse()
             .map((order) => `<div class="list-row" style="cursor:default"><span class="grow"><span class="title" style="font-size:15px">${esc(order.items)}</span><br><span class="muted">${esc(order.address)} · ${money(order.fee)}</span></span>${chip(order.state)}</div>`)
             .join("")}</div>${data.orders.length > 50 ? `<p class="muted">Se muestran los 50 más recientes de ${data.orders.length}.</p>` : ""}`
         : `<div class="card flat">${empty("chart", "Sin resultados", "Prueba con otros filtros.")}</div>`
     }`,
    {
      filter: async (form) => {
        if (Boolean(form.from) !== Boolean(form.to)) return toast("Elige las dos fechas del rango.", "error");
        const next = {};
        if (form.from) Object.assign(next, { from: form.from, to: form.to });
        if (form.state) next.state = form.state;
        if (form.driverId) next.driverId = Number(form.driverId);
        if (form.zoneId) next.zoneId = Number(form.zoneId);
        stack[stack.length - 1][1] = [next];
        await reports(next);
      },
      clear: (button) =>
        run(button, async () => {
          stack[stack.length - 1][1] = [];
          await reports();
        }),
    },
  );
}

async function customer() {
  show(
    "Mi pedido",
    "Confirma y sigue tu domicilio",
    `<form class="card" data-act="lookup">
       <div class="row"><span class="badge-icon tone-orange" style="width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)">${icon("key")}</span>
         <p class="muted grow">Escribe el código que te envió el negocio, por ejemplo <strong>1-a3f2b1c4</strong>.</p></div>
       <label class="field"><span>Código del pedido</span><input name="code" required autocomplete="off" autocapitalize="off" spellcheck="false" style="font-family:ui-monospace,monospace;font-size:18px"></label>
       <button class="btn block accent" type="submit">Buscar mi pedido</button>
     </form>`,
    {
      lookup: async ({ code }) => customerOrder(code.trim(), await api("/api/customer/order", { code })),
    },
  );
}

function customerOrder(code, order, status) {
  const tracking = status
    ? status.available
      ? `${steps(status.state)}<p class="big">${STATES[status.state].label}</p><p class="muted">Actualizado ${clock()}</p>`
      : `<p class="muted">${icon("clock", "sm")} El negocio no tiene habilitada la consulta de estado.</p>`
    : "";
  show(
    "Tu pedido",
    order.confirmed ? "Confirmado" : "Revisa los datos y confírmalo",
    `<div class="card">
       <div class="meta">
         <div>${icon("box")}<span><strong>${esc(order.items)}</strong></span></div>
         <div>${icon("pin")}<span>${esc(order.address)}</span></div>
         <div>${icon("wallet")}<span>Domicilio ${money(order.fee)}</span></div>
       </div>
       ${order.confirmed ? `<span class="chip tone-green">${icon("check", "sm")} Pedido confirmado</span>` : `<button class="btn block accent" data-act="confirm">${icon("check", "sm")} Confirmar pedido</button>`}
     </div>
     <div class="card ${status?.available ? tone(status.state) : ""}">
       <p class="title">Estado del pedido</p>
       ${tracking}
       <button class="btn soft" data-act="status">${icon("refresh", "sm")} ${status ? "Actualizar estado" : "Consultar estado"}</button>
     </div>`,
    {
      confirm: (button) =>
        run(button, async () => {
          if (!(await ask("¿Los datos de tu pedido son correctos?"))) return;
          await api("/api/customer/confirm", { code });
          toast("Pedido confirmado. ¡Gracias!");
          customerOrder(code, { ...order, confirmed: true }, status);
        }),
      status: (button) => run(button, async () => customerOrder(code, order, await api("/api/customer/status", { code }))),
    },
  );
}

const SCREENS = { welcome, register, home, more, business, zones, staff, newOrder, dispatch, deliveries, reports, customer };

(async () => {
  try {
    me = await api("/api/me");
  } catch (error) {
    show("TeleDispatch", "", `<div class="card">${empty("alert", "No pudimos abrir el panel", esc(error.message))}</div>`);
    return;
  }
  root(me.role === "driver" ? "deliveries" : me.role ? "home" : "welcome");
})();
