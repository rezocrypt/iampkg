// CollectionManager.js
import fs from "fs";
import path from "path";

/**
 * Manages loading and merging all collection JSON files
 * from the local ./collections directory (synchronously).
 */
export class CollectionManager {
  /**
   * @param {object} logger - Optional logger with .info/.error.
   */
  constructor(logger) {
    this.logger = logger;
    this.collectionsDir = path.resolve("./collections");
    this.collections = {};

    this._initialize();
  }

  /**
   * Reads all JSON files in ./collections and merges them
   * into one object (synchronously).
   *
   * @private
   * @returns {void}
   */
  _initialize() {
    let files;

    try {
      files = fs.readdirSync(this.collectionsDir);
    } catch (err) {
      throw new Error(`collections directory not found: ${this.collectionsDir}`);
    }

    for (const file of files) {
      if (!file.endsWith(".json")) continue;

      const fullPath = path.join(this.collectionsDir, file);
      const raw = fs.readFileSync(fullPath, "utf8");

      /** @type {Record<string, string[]>} */
      const parsed = JSON.parse(raw);

      for (const [key, arr] of Object.entries(parsed)) {
        if (!Array.isArray(arr)) {
          throw new Error(`Invalid structure in ${file}: '${key}' must be an array`);
        }

        if (!this.collections[key]) {
          this.collections[key] = [];
        }

        for (const item of arr) {
          if (!this.collections[key].includes(item)) {
            this.collections[key].push(item);
          }
        }
      }
    }
  }

  /**
   * Returns the merged collections.
   *
   * @returns {Record<string, string[]>}
   */
  getAllCollections() {
    return this.collections;
  }
}

