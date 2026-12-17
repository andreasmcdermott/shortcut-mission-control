import { createRoot } from "react-dom/client";
import { httpTransport } from "./api/client.ts";
import { simTransport } from "./api/sim.ts";
import { App } from "./App.tsx";
import { soundBoard } from "./sound.ts";
import { ConsoleStore } from "./store.ts";

const store = new ConsoleStore({
	http: httpTransport,
	sim: () => simTransport(),
	storage: localStorage,
	fx: (fx) => soundBoard.play(fx),
});

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element.");
createRoot(root).render(<App store={store} />);
void store.resume();
