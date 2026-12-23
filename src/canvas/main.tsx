import "@fontsource/patrick-hand/latin.css";
import "@fontsource/patrick-hand/latin-ext.css";
import { createRoot } from "react-dom/client";
import { createSandbox } from "../sandbox/index.ts";
import { setBodies } from "../engine/render.ts";
import { createBodies } from "../stage/stage.ts";
import { App } from "./App.tsx";
import "./fonts.css";
import "./style.css";
import { Trip } from "./trip.ts";

setBodies(createBodies());
const trip = new Trip(await createSandbox());
Object.assign(window, { trip }); // for the browser console and the browser test
createRoot(document.getElementById("root")!).render(<App trip={trip} />);
