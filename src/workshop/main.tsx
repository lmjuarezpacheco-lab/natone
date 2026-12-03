import { render } from "preact";
// Roboto, like the panel, served from the extension and not from a font server.
import "@fontsource/roboto/latin-400.css";
import "@fontsource/roboto/latin-500.css";
import "@fontsource/roboto/latin-700.css";
import "@fontsource/roboto/latin-ext-400.css";
import "@fontsource/roboto/latin-ext-500.css";
import "@fontsource/roboto/latin-ext-700.css";
import { lang, t } from "../i18n";
import "../styles.css";
import "./workshop.css";
import { Workshop } from "./Workshop";

document.documentElement.lang = lang();
document.title = t("ws.title");
render(<Workshop />, document.getElementById("app")!);
