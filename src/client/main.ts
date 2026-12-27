import "./styles.css";
import { GameClient } from "./game/GameClient.js";

const canvas = document.getElementById("game-canvas") as HTMLCanvasElement;
const uiRoot = document.getElementById("ui-root") as HTMLElement;

const client = new GameClient(canvas, uiRoot);

if (import.meta.hot) {
  import.meta.hot.dispose(() => client.dispose());
}
