"use strict";

require("dotenv").config();

// Last-resort: don't let a stray promise rejection take down the server.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
});

const { createApp } = require("./src/app");

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();

app.listen(PORT, () => {
  console.log(`HTMLForge listening on http://localhost:${PORT}`);
});
