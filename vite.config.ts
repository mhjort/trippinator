import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The whole page becomes one HTML file, which is then bundled into the server.
export default defineConfig({
  root: "src/canvas",
  plugins: [react(), viteSingleFile()],
  build: { outDir: "../../build", emptyOutDir: true },
});
