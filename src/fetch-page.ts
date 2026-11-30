import { fetchPage } from "./fetch-and-save.js";

fetchPage("http://127.0.0.1:8080/hoodie.html").catch((error) => {
  console.error("Fetch or save failed:", error.message);
  process.exitCode = 1;
});
