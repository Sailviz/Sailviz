import express from "express";
import cors from "cors";
import { RPCHandler } from "@orpc/server/node";
import { mainRouter } from "./contract-implement";
import { toNodeHandler } from "better-auth/node";
import { RequestHeadersPlugin } from "@orpc/server/plugins";

import * as config from "./config";
import { auth } from "@sailviz/auth/auth";
import { generateServer } from "./ws";
import { registerUpdaterRoutes } from "./routes/updater";
import { registerTrackableWebhook } from "./trackableWebhook";

// import { analysisQueue } from "@sailviz/queue";
// import { ExpressAdapter } from "@bull-board/express";
// import { createBullBoard } from "@bull-board/api";
// import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";

const app = express();
app.use(
  cors({
    origin: config.ORIGIN_URL,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  }),
);

const mainHandler = new RPCHandler(mainRouter, {
  plugins: [new RequestHeadersPlugin()],
});

app.all("/api/auth/*splat", toNodeHandler(auth));

// const serverAdapter = new ExpressAdapter();
// serverAdapter.setBasePath("/admin/queues");

// createBullBoard({
//   queues: [new BullMQAdapter(analysisQueue)],
//   serverAdapter,
// });

// // Mount BEFORE RPC catch-all
// app.use("/admin/queues", serverAdapter.getRouter());

registerTrackableWebhook(app);
// parse JSON bodies (oRPC may expect JSON payloads)
app.use(express.json());
registerUpdaterRoutes(app);
// Otherwise a proxy such as nginx may hold back a live stream until it ends.
app.use("/trackable/event/live", (_req, res, next) => {
  res.setHeader("X-Accel-Buffering", "no");
  next();
});
// use a catch-all to let the RPC handler inspect all requests
app.all("{/*path}", async (req, res, next) => {
  const { matched } = await mainHandler.handle(req, res, {
    // RequestHeadersPlugin adds the headers
    context: {},
  });

  if (matched) {
    return;
  }

  next();
});

// Listen on all interfaces to support Android device access when using host IP
app.listen(3000, "0.0.0.0", () => {
  console.log("🚀 oRPC server listening on http://0.0.0.0:3000");
});

const wsserver = generateServer();
wsserver
  .once("error", (err) => {
    console.error("WebSocket server error:", err);
  })
  .listen(config.WS_URL.split(":")[2], () => {
    console.log(`> Ready on ${config.WS_URL}`);
  });
