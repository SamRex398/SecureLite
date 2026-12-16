const mongoose = require("mongoose");
const { logger } = require("../utils/logger");

/** Connects to MongoDB and fails loudly: a process without its database must not start serving. */
async function connectDatabase(url) {
  mongoose.set("strictQuery", true);
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10_000 });
  logger.info("database connected");
  mongoose.connection.on("error", (err) => logger.error("database error", { err }));
  mongoose.connection.on("disconnected", () => logger.warn("database disconnected"));
}

async function disconnectDatabase() {
  await mongoose.disconnect();
}

module.exports = { connectDatabase, disconnectDatabase };
