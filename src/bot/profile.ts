import type { Api } from "grammy";

const DESCRIPTION = [
  "Gestiona tus domicilios desde Telegram: registra pedidos, despáchalos a tus domiciliarios y consulta zonas, tarifas y reportes.",
  "Si eres cliente, confirma y sigue tu pedido con el código que te dieron.",
].join("\n\n");

const NAME = "TeleDispatch";

const SHORT_DESCRIPTION = "Pedidos, despacho y entregas de tu negocio de domicilios.";

export async function publishBotProfile(api: Api, webAppUrl?: string): Promise<void> {
  await api.setMyName(NAME);
  await api.setMyDescription(DESCRIPTION);
  await api.setMyShortDescription(SHORT_DESCRIPTION);
  await api.setChatMenuButton({
    menu_button: webAppUrl ? { type: "web_app", text: "Abrir panel", web_app: { url: webAppUrl } } : { type: "commands" },
  });
}
