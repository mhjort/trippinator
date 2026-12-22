import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The whole page becomes one HTML file, which is then bundled into the server.
export default defineConfig({
  root: "src/canvas",
  plugins: [react(), viteSingleFile()],
  // Browsers that know light-dark(). For older ones the build would replace it with something that ignores our night.
  build: { target: ["chrome123", "firefox120", "safari17.5"], outDir: "../../build", emptyOutDir: true },
});
