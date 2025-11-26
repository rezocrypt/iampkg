import fs from "fs";
import path from "path";
import chalk from "chalk";
import { Programs } from "./modules/Programs.js";
import { ShellUtils } from "./libs/ShellUtils.js";
import { CollectionManager } from "./modules/Collections.js";

/**
 * Load and parse config.json.
 *
 * @returns {Object}
 * @throws {Error} If config.json is missing or invalid.
 */
function loadConfigs() {
        const raw = fs.readFileSync("./config.json", "utf8");
        return JSON.parse(raw);
}

const configs = loadConfigs();
ShellUtils.ENABLE_LOGS = configs.printLogs !== false;
const programs = new Programs(configs);

const [rawCmd, ...restArgs] = process.argv.slice(2);
const pkg = restArgs[0] ?? null;

/**
 * Command definitions with aliases and handlers.
 */
const COMMANDS = {
        install: {
                names: ["install", "add"],
                args: "<package>",
                description: "Install a program",
                handler: handleInstall,
        },
        runinstruction: {
                names: ["runinstruction", "rinstr", "ri"],
                args: "<package> <instruction...>",
                description: "Run one or multiple instructions for a program",
                handler: handleRunInstruction,
        },
        listcollections: {
                names: ["list-collections", "listcollections", "lcol"],
                args: "",
                description: "List all available collections",
                handler: handleListCollections,
        },

        uninstall: {
                names: ["uninstall", "remove", "delete"],
                args: "<package>",
                description: "Uninstall a program",
                handler: handleUninstall,
        },
        calibrate: {
                names: ["calibrate"],
                args: "",
                description: "Recreate binaries for current OS/ARCH",
                handler: handleCalibrate,
        },
        "list-installed": {
                names: ["list-installed"],
                args: "",
                description: "Show installed programs",
                handler: handleListInstalled,
        },
        exists: {
                names: ["exists"],
                args: "<package>",
                description: "Check if program exists in registry",
                handler: handleExists,
        },
        list: {
                names: ["list"],
                args: "",
                description: "List all available programs",
                handler: handleListAvailable,
        },
        search: {
                names: ["search", "find"],
                args: "",
                description: "Search available programs with fzf",
                handler: handleSearch,
        },
        reinstall: {
                names: ["reinstall", "re-add", "update"],
                args: "<package>",
                description: "Uninstall then install a program",
                handler: handleReinstall,
        },
        clearall: {
                names: ["clear-all", "clearall", "reset"],
                args: "",
                description: "Remove all installed programs and all binaries",
                handler: handleClearAll,
        },
        searchinstall: {
                names: ["search-install", "searchinstall", "si"],
                args: "",
                description: "Search with fzf and install the selected program",
                handler: handleSearchInstall,
        },
        clear: {
                names: ["clear"],
                args: "",
                description: "Run clear instruction for all installed programs",
                handler: () => {
                        programs.clearInstalled();
                        ShellUtils.log(
                                "success",
                                "All installed programs unused data was cleared.",
                        );
                },
        },
        selfinstall: {
                names: ["self-install", "selfinstall", "install-self", "setup"],
                args: "",
                description: "Install iampkg itself into a chosen directory",
                handler: handleSelfInstall,
        },
        installcollection: {
                names: ["install-collection", "installcollection", "icol"],
                args: "<name>",
                description: "Install all programs from a collection",
                handler: handleInstallCollection,
        },
        uninstallcollection: {
                names: ["uninstall-collection", "ucol"],
                args: "<name>",
                description: "Uninstall all programs in a collection",
                handler: handleUninstallCollection,
        },
        reinstallcollection: {
                names: ["reinstall-collection", "rcol"],
                args: "<name>",
                description: "Reinstall all programs in a collection (uninstall → install)",
                handler: handleReinstallCollection,
        },
};
/* -------------------------------------------------------------
   Helper: Recursively copy directory or file (pure Node)
------------------------------------------------------------- */
function copyRecursive(src, dest, exclude = []) {
        const stats = fs.statSync(src);

        // Skip excluded directories
        if (stats.isDirectory()) {
                if (exclude.includes(path.basename(src))) return;

                fs.mkdirSync(dest, { recursive: true });
                const items = fs.readdirSync(src);

                for (const item of items) {
                        copyRecursive(path.join(src, item), path.join(dest, item), exclude);
                }
        } else {
                fs.copyFileSync(src, dest);
        }
}

/* -------------------------------------------------------------
   Helper: Build and return all target paths
------------------------------------------------------------- */
function prepareInstallPaths(parentDir) {
        const absParent = path.resolve(parentDir);
        const projectDir = path.join(absParent, "iampkg");
        const internalBin = path.join(projectDir, "bin");
        const externalBin = path.join(projectDir, "iampkg_bin");
        const wrapperPath = path.join(externalBin, "iampkg");

        return { absParent, projectDir, internalBin, externalBin, wrapperPath };
}

/* -------------------------------------------------------------
   Helper: Ask user how to install over existing directory
------------------------------------------------------------- */
async function promptInstallMode(projectDir) {
        if (!fs.existsSync(projectDir)) return "full";

        ShellUtils.log("warn", `Existing installation detected at: ${projectDir}`);

        const choice = await ShellUtils.ask(
                "1) Remove & Install Fresh\n" +
                "2) Install Only Source (keep programs & bin)\n" +
                "3) Cancel\n" +
                "Choose option (1/2/3): ",
        );

        if (choice === "1") return "full-replace";
        if (choice === "2") return "source-only";
        return "cancel";
}

/* -------------------------------------------------------------
   Helper: Full copy (remove old installation if needed)
------------------------------------------------------------- */
function copyFullProject(sourceDir, projectDir, mode) {
        if (mode === "full-replace") {
                fs.rmSync(projectDir, { recursive: true, force: true });
        }

        copyRecursive(sourceDir, projectDir);
}

/* -------------------------------------------------------------
   Helper: Source-only copy (skip bin & programs)
------------------------------------------------------------- */
function copySourceOnly(sourceDir, projectDir) {
        fs.mkdirSync(projectDir, { recursive: true });

        const exclude = ["bin", "programs", "iampkg_bin"];

        const items = fs.readdirSync(sourceDir);
        for (const item of items) {
                copyRecursive(
                        path.join(sourceDir, item),
                        path.join(projectDir, item),
                        exclude,
                );
        }
}

/* -------------------------------------------------------------
   Helper: Create launcher in project/iampkg_bin/
------------------------------------------------------------- */
function createGlobalLauncher(projectDir, externalBin, wrapperPath) {
        fs.mkdirSync(externalBin, { recursive: true });

        const script = `#!/bin/bash
cd "${projectDir}" || exit 1
npm run dev --silent "$@"
`;

        fs.writeFileSync(wrapperPath, script, { mode: 0o755 });
}

/* -------------------------------------------------------------
   Helper: Update PATH in ~/.bashrc if needed
------------------------------------------------------------- */
async function updateBashrcIfNeeded(internalBin, externalBin) {
        const answer = await ShellUtils.ask("Add PATH entries to ~/.bashrc? (y/n): ");
        if (answer.toLowerCase() !== "y") return;

        const bashrc = path.join(process.env.HOME, ".bashrc");
        let content = "";
        try {
                content = fs.readFileSync(bashrc, "utf8");
        } catch { }

        const lines = [];
        if (!content.includes(externalBin))
                lines.push(`export PATH="${externalBin}:$PATH"`);
        if (!content.includes(internalBin))
                lines.push(`export PATH="${internalBin}:$PATH"`);

        if (lines.length === 0) {
                ShellUtils.log("info", "PATH already configured.");
                return;
        }

        try {
                fs.appendFileSync(bashrc, `\n# iampkg\n${lines.join("\n")}\n`);
                ShellUtils.log("success", "Updated ~/.bashrc");
        } catch {
                ShellUtils.log("error", "Failed updating ~/.bashrc");
        }
}

/* -------------------------------------------------------------
   MAIN: handleSelfInstall ORCHESTRATOR
------------------------------------------------------------- */
export async function handleSelfInstall() {
        ShellUtils.log("info", "Starting self-install...");

        const parentDir = await ShellUtils.ask(
                "Choose parent directory for installation (example: ~/Tools): ",
        );
        if (!parentDir) {
                ShellUtils.log("error", "No directory specified.");
                return;
        }

        const sourceDir = process.cwd();
        const { projectDir, internalBin, externalBin, wrapperPath } =
                prepareInstallPaths(parentDir);

        // Decide install mode
        const mode = await promptInstallMode(projectDir);
        if (mode === "cancel") {
                ShellUtils.log("info", "Cancelled.");
                return;
        }

        // Copy files
        if (mode === "full" || mode === "full-replace") {
                copyFullProject(sourceDir, projectDir, mode);
        } else if (mode === "source-only") {
                copySourceOnly(sourceDir, projectDir);
        }

        // Ensure required dirs
        fs.mkdirSync(internalBin, { recursive: true });
        fs.mkdirSync(externalBin, { recursive: true });

        // Create launcher
        createGlobalLauncher(projectDir, externalBin, wrapperPath);

        // Update PATH
        await updateBashrcIfNeeded(internalBin, externalBin);

        ShellUtils.log("success", "iampkg installed successfully.");
        ShellUtils.log("info", "Restart terminal or run: source ~/.bashrc");
}

/**
 * Handle "clear-all".
 * Removes all installed program data and all binaries.
 */
function handleClearAll() {
        const base = configs.programsPath;
        const bin = configs.binPath;

        // Remove platform-specific program directories
        try {
                fs.rmSync(base, { recursive: true, force: true });
                fs.mkdirSync(base, { recursive: true });
        } catch (error) {
                ShellUtils.log("error", "Failed clearing program directories.");
                return;
        }

        // Remove all binaries
        try {
                fs.rmSync(bin, { recursive: true, force: true });
                fs.mkdirSync(bin, { recursive: true });
        } catch (error) {
                ShellUtils.log("error", "Failed clearing binaries directory.");
                return;
        }

        ShellUtils.log("success", "All installed programs and binaries cleared.");
}

/**
 * Handle "reinstall".
 * Performs: uninstall → install
 *
 * @param {string|null} name
 */
function handleReinstall(name) {
        requirePackageName(name);

        if (!programs.programExists(name)) {
                ShellUtils.log("error", `No such program: ${name}`);
                return;
        }

        // Uninstall phase
        try {
                const prog = programs.createProgram(name);
                prog.uninstall();
                ShellUtils.log("success", `Program ${name} uninstalled.`);
        } catch (error) {
                ShellUtils.log(
                        "error",
                        `Failed during uninstall phase of ${name}: ${error.message}`,
                );
                return; // do NOT attempt reinstall
        }

        // Install phase
        try {
                const prog = programs.createProgram(name);
                prog.install();
                ShellUtils.log("success", `Program ${name} reinstalled successfully.`);
        } catch (error) {
                ShellUtils.log(
                        "error",
                        `Failed during install phase of ${name}: ${error.message}`,
                );
                throw error;
        }
}

/**
 * Handle "search".
 * Opens fzf with all available package names.
 */
function handleSearch() {
        const names = programs.getAllProgramsNames();

        if (names.length === 0) {
                console.log(chalk.gray("No programs available."));
                return;
        }

        const result = ShellUtils.fzf(names, "search> ");

        if (!result) {
                ShellUtils.log("warn", "Search cancelled.");
                return;
        }

        ShellUtils.log("info", `Selected: ${result}`);
}

/**
 * Handle "search-install".
 * Runs fzf and installs the selected package.
 */
function handleSearchInstall() {
        const names = programs.getAllProgramsNames();

        if (names.length === 0) {
                ShellUtils.log("warn", "No programs available.");
                return;
        }

        const result = ShellUtils.fzf(names, "install> ");

        if (!result) {
                ShellUtils.log("warn", "Search cancelled.");
                return;
        }

        ShellUtils.log("info", `Selected: ${result}`);

        // Reuse main install handler
        handleInstall(result);
}

/**
 * Resolve a command definition by name or alias.
 * Supports:
 * - exact match
 * - best "startsWith" partial match
 *
 * @param {string|undefined} name
 * @returns {{names:string[], args:string, description:string, handler:Function}|null}
 */
function resolveCommand(name) {
        if (!name) return null;

        const lower = String(name).toLowerCase();

        // 1. Exact match
        for (const def of Object.values(COMMANDS)) {
                if (def.names.includes(lower)) return def;
        }

        // 2. Best partial match (alias startsWith input)
        for (const def of Object.values(COMMANDS)) {
                for (const alias of def.names) {
                        if (alias.startsWith(lower)) {
                                return def; // first matching definition
                        }
                }
        }

        return null;
}

/**
 * Print usage information based on COMMANDS table.
 */
function printUsage() {
        console.log(chalk.bold("Usage:"));

        for (const def of Object.values(COMMANDS)) {
                const primary = def.names[0];
                const aliases =
                        def.names.length > 1
                                ? ` (aliases: ${def.names.slice(1).join(", ")})`
                                : "";

                const line =
                        "  " +
                        chalk.cyan(`iampkg ${primary} ${def.args}`.trimEnd()) +
                        (def.description
                                ? " " + chalk.gray("- " + def.description + aliases)
                                : "");

                console.log(line);
        }
}

/**
 * Ensure that a package name is provided.
 *
 * @param {string|null} name
 * @throws {Error}
 */
function requirePackageName(name) {
        if (!name) {
                throw new Error("Package name required");
        }
}

/**
 * Handle "install" command.
 *
 * @param {string|null} name
 */
function handleInstall(name) {
        requirePackageName(name);

        if (!programs.programExists(name)) {
                ShellUtils.log("error", `No such program: ${name}`);
                return;
        }

        const installed = programs.getInstalledPrograms();
        if (installed.includes(name)) {
                ShellUtils.log("warn", `Program ${name} is already installed.`);
                return;
        }

        try {
                const prog = programs.createProgram(name);
                prog.install();
                ShellUtils.log("success", `Program ${name} installed successfully.`);
        } catch (error) {
                ShellUtils.log(
                        "error",
                        `Failed to install program ${name}, error: ${error.message}`,
                );
                throw error;
        }
}

/**
 * Handle "uninstall" / "remove" / "delete".
 *
 * @param {string|null} name
 */
function handleUninstall(name) {
        requirePackageName(name);

        try {
                const prog = programs.createProgram(name);
                if (!prog) {
                        ShellUtils.log(
                                "error",
                                `Cannot uninstall, no such program definition: ${name}`,
                        );
                        return;
                }

                prog.uninstall();
                ShellUtils.log("success", `Program ${name} uninstalled successfully.`);
        } catch (error) {
                ShellUtils.log(
                        "error",
                        `Failed to uninstall program ${name}, error: ${error.message}`,
                );
        }
}

/**
 * Handle "calibrate".
 */
function handleCalibrate() {
        programs.calibrateBinaries();
        ShellUtils.log("success", "Calibrated binaries successfully.");
}

/**
 * Handle "list-installed".
 */
function handleListInstalled() {
        const list = programs.getInstalledPrograms();
        if (list.length === 0) {
                console.log(chalk.gray("No programs installed."));
                return;
        }

        console.log(chalk.green("Installed programs:"));
        for (const p of list) {
                console.log("  • " + chalk.white(p));
        }
}

/**
 * Handle "exists".
 *
 * @param {string|null} name
 */
function handleExists(name) {
        requirePackageName(name);

        const ok = programs.programExists(name);
        console.log(
                ok
                        ? chalk.green(`✔ Program exists: ${name}`)
                        : chalk.red(`✘ Program does NOT exist: ${name}`),
        );
}

/**
 * Handle "list".
 */
function handleListAvailable() {
        const names = programs.getAllProgramsNames();
        if (names.length === 0) {
                console.log(chalk.gray("No available instructions."));
                return;
        }

        console.log(chalk.blue("Available programs:"));
        for (const n of names) {
                console.log("  • " + chalk.white(n));
        }
}

/**
 * Handle "install-collection".
 *
 * @param {string|null} name
 */
function handleInstallCollection(name) {
        requirePackageName(name);

        // Create local instance here
        const cm = new CollectionManager(console);
        const collections = cm.getAllCollections();

        if (!collections[name]) {
                ShellUtils.log("error", `No such collection: ${name}`);
                return;
        }

        const list = collections[name];

        if (!Array.isArray(list) || list.length === 0) {
                ShellUtils.log("warn", `Collection '${name}' is empty.`);
                return;
        }

        ShellUtils.log("info", `Installing collection '${name}'...`);

        for (const pkgName of list) {
                handleInstall(pkgName);
        }

        ShellUtils.log("success", `Collection '${name}' installed.`);
}

/**
 * Handle "uninstall-collection".
 *
 * @param {string|null} name
 */
function handleUninstallCollection(name) {
        requirePackageName(name);

        const cm = new CollectionManager(console);
        const collections = cm.getAllCollections();

        if (!collections[name]) {
                ShellUtils.log("error", `No such collection: ${name}`);
                return;
        }

        const list = collections[name];

        if (!Array.isArray(list) || list.length === 0) {
                ShellUtils.log("warn", `Collection '${name}' is empty.`);
                return;
        }

        ShellUtils.log("info", `Uninstalling collection '${name}'...`);

        for (const pkgName of list) {
                handleUninstall(pkgName);
        }

        ShellUtils.log("success", `Collection '${name}' uninstalled.`);
}

/**
 * Handle "reinstall-collection".
 * Performs uninstall → install for each program in the collection.
 *
 * @param {string|null} name
 */
function handleReinstallCollection(name) {
        requirePackageName(name);

        const cm = new CollectionManager(console);
        const collections = cm.getAllCollections();

        if (!collections[name]) {
                ShellUtils.log("error", `No such collection: ${name}`);
                return;
        }

        const list = collections[name];

        if (!Array.isArray(list) || list.length === 0) {
                ShellUtils.log("warn", `Collection '${name}' is empty.`);
                return;
        }

        ShellUtils.log("info", `Reinstalling collection '${name}'...`);

        for (const pkgName of list) {
                handleReinstall(pkgName);
        }

        ShellUtils.log("success", `Collection '${name}' reinstalled.`);
}

/**
 * Handle "runinstruction" for one or multiple instructions.
 *
 * Usage:
 *   iampkg ri <package> <instruction1> <instruction2> ...
 *
 * @param {string|null} pkgName
 */
function handleRunInstruction(pkgName) {
        requirePackageName(pkgName);

        // instructions start from restArgs[1]
        const instructions = restArgs.slice(1);

        if (instructions.length === 0) {
                ShellUtils.log("error", "At least one instruction required.");
                return;
        }

        if (!programs.programExists(pkgName)) {
                ShellUtils.log("error", `No such program: ${pkgName}`);
                return;
        }

        let prog;

        try {
                prog = programs.createProgram(pkgName);
        } catch (error) {
                ShellUtils.log(
                        "error",
                        `Failed to load program ${pkgName}: ${error.message}`,
                );
                return;
        }

        for (const instr of instructions) {
                try {
                        prog.runInstructions(instr);
                        ShellUtils.log("info", `Instruction '${instr}' executed for ${pkgName}.`);
                } catch (error) {
                        ShellUtils.log(
                                "error",
                                `Failed to run instruction '${instr}' for ${pkgName}: ${error.message}`,
                        );
                }
        }
}

/**
 * Handle "list-collections".
 * Prints all collections and their programs.
 */
function handleListCollections() {
        const cm = new CollectionManager(console);
        const collections = cm.getAllCollections();

        const keys = Object.keys(collections);

        if (keys.length === 0) {
                console.log(chalk.gray("No collections found."));
                return;
        }

        console.log(chalk.blue("Available collections:\n"));

        for (const key of keys) {
                const list = collections[key] ?? [];
                const count = list.length;

                console.log(
                        "  " +
                        chalk.cyan(key) +
                        chalk.gray(`  (${count} program${count === 1 ? "" : "s"})`),
                );

                if (count > 0) {
                        for (const item of list) {
                                console.log("    • " + chalk.white(item));
                        }
                }

                console.log(); // spacing
        }
}

// ───────────────────────────────────────────────────────────────
// Dispatch
// ───────────────────────────────────────────────────────────────

const commandDef = resolveCommand(rawCmd);

if (!commandDef) {
        printUsage();
        process.exit(1);
}

try {
        commandDef.handler(pkg);
} catch {
        process.exit(1);
}
