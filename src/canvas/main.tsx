import "@fontsource/patrick-hand/latin.css";
import "@fontsource/patrick-hand/latin-ext.css";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./style.css";
import { Trip } from "./trip.ts";

const trip = new Trip();
Object.assign(window, { trip }); // for the browser console and the browser test
createRoot(document.getElementById("root")!).render(<App trip={trip} />);
