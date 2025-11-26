import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { ShellUtils } from '../libs/ShellUtils.js';

/**
 * Manages loading, storing, and instantiating all program instructions.
 *
 * Responsibilities:
 * - Load all JSON instruction files.
 * - Provide access to merged instruction sets.
 * - Construct Program instances.
 * - Detect installed programs by validating executables/wrappers.
 * - Rebuild (calibrate) binaries for the current OS/ARCH.
 */
export class Programs {
        /**
         * @param {Object} configs Global configuration object.
         * @param {string} configs.instructionsPath Directory with JSON instruction files.
         * @param {string} configs.programsPath Directory where program data is stored.
         * @param {string} configs.binPath Directory where executables are linked/wrapped.
         * @param {boolean} configs.verbose Enable verbose output.
         */
        constructor(configs) {
                this.configs = configs;

                this.instructionsPath = configs.instructionsPath;
                this.programsPath = configs.programsPath;

                this._all = {};

                // Configure stdio mode based on verbosity
                this.configs.stdio = this.configs.verbose
                        ? ['inherit', 'inherit', 'inherit']
                        : ['ignore', 'ignore', 'ignore'];

                this.#loadInstructions();
        }

        /**
         * Load and merge all instruction JSON files inside instructionsPath.
         *
         * Each file is expected to export an object:
         * {
         *   "programName": { ...instructions }
         * }
         *
         * @private
         * @throws {Error} If a JSON file is malformed.
         */
        #loadInstructions() {
                const files = fs.readdirSync(this.instructionsPath);

                for (const file of files) {
                        if (!file.endsWith('.json')) continue;

                        const full = path.join(this.instructionsPath, file);
                        const raw = fs.readFileSync(full, 'utf8');

                        let parsed;
                        try {
                                parsed = JSON.parse(raw);
                        } catch (err) {
                                throw new Error(
                                        `Invalid JSON in ${file}: ${err.message}`,
                                );
                        }

                        Object.assign(this._all, parsed);
                }
        }

        /**
         * Run the `clear` instruction for every installed program.
         *
         * @returns {void}
         */
        clearInstalled() {
                const installed = this.getInstalledPrograms();

                for (const name of installed) {
                        const data = this._all[name];
                        const prog = new Program(name, data, this.configs);

                        try {
                                prog.runInstructions('clear');
                                ShellUtils.log('success', `Cleared: ${name}`);
                        } catch (err) {
                                ShellUtils.log(
                                        'warn',
                                        `Failed clearing ${name}: ${err.message}`,
                                );
                        }
                }
        }

        /**
         * Get merged instructions for all programs.
         * @returns {Object}
         */
        getAllInstructions() {
                return this._all;
        }

        /**
         * Check whether a program with the given name exists.
         *
         * @param {string} name Program name.
         * @returns {boolean}
         */
        programExists(name) {
                return Object.prototype.hasOwnProperty.call(this._all, name);
        }

        /**
         * List all program names available in instructions.
         *
         * @returns {string[]}
         */
        getAllProgramsNames() {
                return Object.keys(this._all);
        }

        /**
         * Get instructions for a specific program.
         *
         * @param {string} program Program name.
         * @returns {Object|null} Instruction object or null if not found.
         */
        getProgramInstructions(program) {
                return this._all[program] || null;
        }

        /**
         * Create a Program instance for a specific program.
         *
         * @param {string} name Program name.
         * @returns {Program|null} New Program instance or null.
         */
        createProgram(name) {
                const data = this._all[name];
                if (!data) return null;

                return new Program(name, data, this.configs);
        }

        /**
         * Detect installed programs by checking:
         * - Whether their linked executables exist in bin/
         * - Whether symlink/wrapper targets still exist
         * - Whether OS and ARCH inside the path match current system
         *
         * @returns {string[]} List of installed program names.
         */
        getInstalledPrograms() {
                const result = new Set();
                const binDir = this.configs.binPath;

                if (!fs.existsSync(binDir)) return [];

                for (const progName of Object.keys(this._all)) {
                        const pkg = this._all[progName];
                        const list = pkg.executables || [];

                        for (let exe of list) {
                                // Remove @[conditions] from executable entry
                                exe = exe.replace(/@\[[^\]]+\]/g, '').trim();
                                if (!exe) continue;

                                // Normalize relative path
                                if (exe.startsWith('./')) exe = exe.slice(2);
                                const exeName = path.basename(exe);

                                const linkPath = path.join(binDir, exeName);
                                if (!fs.existsSync(linkPath)) continue;

                                // Inspect link (symlink or wrapper)
                                let stat;
                                try {
                                        stat = fs.lstatSync(linkPath);
                                } catch {
                                        continue;
                                }

                                let targetPath = null;

                                if (stat.isSymbolicLink()) {
                                        try {
                                                targetPath =
                                                        fs.realpathSync(
                                                                linkPath,
                                                        );
                                        } catch {
                                                continue; // broken symlink
                                        }
                                } else if (stat.isFile()) {
                                        // Wrapper file → extract REAL="..."
                                        const content = fs.readFileSync(
                                                linkPath,
                                                'utf8',
                                        );
                                        const match =
                                                content.match(/REAL="([^"]+)"/);
                                        if (!match) continue;

                                        targetPath = match[1];
                                        if (!fs.existsSync(targetPath))
                                                continue;
                                } else {
                                        continue;
                                }

                                // Verify OS + ARCH match inside target path
                                const os = ShellUtils.getOSFamily();
                                const arch = ShellUtils.getArchFamily();
                                const parts = targetPath.split(path.sep);

                                if (!parts.includes(os)) continue;
                                if (!parts.includes(arch)) continue;

                                result.add(progName);
                                break;
                        }
                }

                return Array.from(result);
        }

        /**
         * Recreate all binaries for the current OS/ARCH.
         *
         * Steps:
         * 1. Clear bin/ directory.
         * 2. Re-run `~install` for each program.
         */
        calibrateBinaries() {
                const binDir = this.configs.binPath;

                // Clear bin/
                try {
                        fs.rmSync(binDir, { recursive: true, force: true });
                } catch { }
                fs.mkdirSync(binDir, { recursive: true });

                // Re-link executables for each program
                for (const name of Object.keys(this._all)) {
                        const data = this._all[name];
                        const prog = new Program(name, data, this.configs);

                        try {
                                prog.runInstructions('~install');
                        } catch {
                                // Some programs may not be installed → ignore
                        }
                }
        }
}

/**
 * Represents a single program entry in the package manager.
 *
 * A Program instance stores:
 * - its name
 * - its instruction sets (download/build/install/etc.)
 * - resolver and environment configuration
 *
 * It provides methods to:
 * - run instruction phases
 * - install dependencies
 * - download/build/install the program
 * - create symlinks or wrappers
 * - uninstall programs
 * - filter commands based on OS/ARCH tags
 * - manage platform-specific execution directories
 */
class Program {
        /**
         * Construct a Program instance.
         *
         * @param {string} name Program name.
         * @param {Object} instructions Instruction object defining phases and commands.
         * @param {Object} configs Global configuration object for the package manager.
         */
        constructor(name, instructions, configs) {
                // Regex used to detect condition blocks in commands (e.g. @[linux,x86_64])
                this.CONDITION_REGEX = /@\[(.+?)\]/g;

                this.name = name;
                this.instructions = instructions;
                this.configs = configs;
        }

        /**
         * Extract condition tags from a command line and return both:
         * - `tags`: an array of all parsed condition tags
         * - `clean`: the command string with all condition blocks removed
         *
         * Condition blocks have the form:
         *   @[linux]
         *   @[x86_64]
         *   @[linux, x86_64]
         *
         * Multiple blocks can appear anywhere in a single command.
         *
         * @param {string} line Raw command line from instruction list.
         * @returns {{tags: string[], clean: string}} Parsed tags and cleaned command.
         */
        #extractConditionsAndCommand(line) {
                const tags = [];
                let match;

                // Capture all occurrences of @[tag1, tag2, ...]
                while ((match = this.CONDITION_REGEX.exec(line)) !== null) {
                        const raw = match[1]; // inner content of @[...]
                        const parts = raw.split(',').map((s) => s.trim());
                        tags.push(...parts);
                }

                // Remove all condition markers from the final command
                const clean = line.replace(this.CONDITION_REGEX, '').trim();

                return { tags, clean };
        }

        /**
         * Check whether all condition tags match the current OS or architecture.
         *
         * Matching rules:
         * - If no tags are present → command is always valid.
         * - A tag matches if it equals:
         *     • the current OS family  (ShellUtils.getOSFamily())
         *     • the current ARCH family (ShellUtils.getArchFamily())
         * - All tags must match; one mismatch excludes the command.
         *
         * @param {string[]} tags List of condition tags extracted from a command.
         * @returns {boolean} True if the command applies to this system.
         */
        #conditionsMatch(tags) {
                // No conditions → always valid
                if (tags.length === 0) return true;

                const os = ShellUtils.getOSFamily();
                const arch = ShellUtils.getArchFamily();

                // Every tag must match OS or ARCH
                for (const tag of tags) {
                        if (tag === os) continue;
                        if (tag === arch) continue;
                        return false; // one mismatch → reject
                }

                return true;
        }

        /**
         * Filter a command list based on conditional tags.
         *
         * Each command may contain a condition block of the form:
         *   @[tag1, tag2, ...]
         *
         * Processing steps:
         * 1. Extract condition tags and the cleaned command string.
         * 2. Evaluate whether the tags match the current OS/ARCH.
         * 3. Keep the command only if the conditions match.
         *
         * @param {string[]} list List of raw commands from instructions.
         * @returns {string[]} Filtered commands ready to execute.
         */
        #filterCommands(list) {
                const result = [];

                for (const line of list) {
                        const { tags, clean } =
                                this.#extractConditionsAndCommand(line);

                        // Only include the command if all conditions match
                        if (this.#conditionsMatch(tags)) {
                                result.push(clean);
                        }
                }

                return result;
        }

        /**
         * Ensure that the per-platform working directory exists:
         *   programsPath / osFamily / archFamily
         *
         * Steps:
         * 1. Detect OS family and architecture family.
         * 2. Construct the correct platform-specific directory path.
         * 3. Create the directory recursively if missing.
         * 4. Return the full resolved path.
         *
         * @private
         * @returns {string|null} Full execution path, or null if resolution fails.
         */
        #ensureExecutionPath() {
                const os = ShellUtils.getOSFamily();
                const arch = ShellUtils.getArchFamily();

                if (!os || !arch) return null;

                const base = this.configs.programsPath;
                const full = path.join(base, os, arch);

                try {
                        // Ensure directory hierarchy exists
                        fs.mkdirSync(full, { recursive: true });
                        return full;
                } catch {
                        return null;
                }
        }

        /**
         * Link all executables or generate wrapper scripts depending on
         * `instructions.useWrapper`.
         *
         * Steps:
         * 1. Validate and filter the executable list.
         * 2. Resolve the base execution directory.
         * 3. Ensure the bin directory exists.
         * 4. For each executable path:
         *    - Normalize, validate, and resolve it.
         *    - Create either a wrapper or a symlink.
         *
         * @returns {boolean} True when all executables are processed.
         * @throws {Error} If execution path is missing or no valid executables exist.
         */
        #linkExecutables() {
                const raw = this.instructions.executables;

                // No executables defined → treat as no-op
                if (!Array.isArray(raw) || raw.length === 0) {
                        return true;
                }

                // Filter instructions (arch/OS conditions)
                const list = this.#filterCommands(raw);
                if (list.length === 0) {
                        return true;
                }

                // Final validation
                if (!Array.isArray(list) || list.length === 0) {
                        throw new Error('No executables defined');
                }

                // Base execution directory required for resolving paths
                const base = this.#ensureExecutionPath();
                if (!base) {
                        throw new Error('Execution path not available');
                }

                // Prepare bin directory before linking/wrapping
                this.#prepareBinDir();

                // Wrapper mode chosen by package definition
                const useWrapper = this.instructions.useWrapper === true;

                // Process each executable path
                for (let exePath of list) {
                        this.#processExecutable(base, exePath, useWrapper);
                        ShellUtils.log(
                                '#b084f5',
                                `New executable [${path.basename(exePath)}] has been added.`,
                        );
                }

                return true;
        }

        /**
         * Ensure that the bin directory exists.
         *
         * Creates the directory recursively if missing.
         *
         * @throws {Error} If directory creation fails.
         */
        #prepareBinDir() {
                try {
                        fs.mkdirSync(this.configs.binPath, { recursive: true });
                } catch {
                        throw new Error('Failed to create bin directory');
                }
        }

        /**
         * Process a single executable path and create its corresponding launcher.
         *
         * Steps:
         * 1. Normalize "./" prefix in relative paths.
         * 2. Resolve full absolute path to the executable.
         * 3. Validate that the file exists and is a regular file.
         * 4. Compute the final link/wrapper path inside bin/.
         * 5. Remove any existing link with the same name.
         * 6. Create either:
         *    - a wrapper script (if `useWrapper` is true), or
         *    - a relative symlink (if `useWrapper` is false).
         *
         * @param {string} base Base directory where the executable resides.
         * @param {string} exePath Relative path to the executable.
         * @param {boolean} useWrapper Whether to create a wrapper instead of a symlink.
         * @throws {Error} If the executable is missing or invalid.
         */
        #processExecutable(base, exePath, useWrapper) {
                // Normalize "./" prefix
                if (exePath.startsWith('./')) {
                        exePath = exePath.slice(2);
                }

                // Resolve full absolute path
                const full = path.resolve(base, exePath);

                // Must exist on filesystem
                if (!fs.existsSync(full)) {
                        throw new Error(`Executable not found: ${full}`);
                }

                // Must be a file, not a folder
                const stats = fs.statSync(full);
                if (!stats.isFile()) {
                        throw new Error(`Executable is not a file: ${full}`);
                }

                // Determine target link path in bin/
                const exeName = path.basename(exePath);
                const linkPath = path.join(this.configs.binPath, exeName);

                // Remove any existing link/wrapper
                try {
                        fs.unlinkSync(linkPath);
                } catch { }

                // Create final launcher
                if (useWrapper) {
                        this.#createWrapper(linkPath, full);
                } else {
                        this.#createSymlink(linkPath, full);
                }
        }

        /**
         * Create a wrapper script in the bin directory that executes the program
         * from its own directory.
         *
         * Wrapper behavior:
         * 1. Resolve the real executable path.
         * 2. `cd` into that directory.
         * 3. Execute the real binary while forwarding all arguments.
         *
         * @param {string} linkPath Path of the wrapper script inside bin/.
         * @param {string} fullExePath Absolute path to the original executable.
         * @throws {Error} If writing the wrapper script fails.
         */
        #createWrapper(linkPath, fullExePath) {
                const wrapper = `#!/usr/bin/env bash
REAL="${fullExePath}"
cd "$(dirname "$REAL")"
exec "$REAL" "$@"
`;

                try {
                        fs.writeFileSync(linkPath, wrapper, { mode: 0o755 });
                } catch {
                        throw new Error(`Failed creating wrapper: ${linkPath}`);
                }
        }

        /**
         * Create a relative symlink inside the bin directory.
         *
         * Steps:
         * 1. Convert the absolute executable path into a relative path
         *    (relative to the bin directory).
         * 2. Create a symbolic link pointing to that relative target.
         *
         * @param {string} linkPath Path of the symlink to create inside bin/.
         * @param {string} fullExePath Absolute path of the original executable file.
         * @throws {Error} If symlink creation fails.
         */
        #createSymlink(linkPath, fullExePath) {
                // Compute relative path from bin/ to the actual executable
                const relative = path.relative(
                        this.configs.binPath,
                        fullExePath,
                );

                // Create the symlink
                try {
                        fs.symlinkSync(relative, linkPath);
                } catch {
                        throw new Error(`Failed creating symlink: ${linkPath}`);
                }
        }

        /**
         * Install all dependencies declared under `depends`.
         *
         * Resolution order for each dependency:
         * 1. If the command already exists on the system → skip.
         * 2. If the dependency is a known Program → install via internal package registry.
         * 3. Otherwise → install using the system package manager (apt/pacman/pkg, etc.).
         *
         * @returns {boolean} True when all dependencies are resolved.
         * @throws {Error} If installation fails or no resolver is available.
         */
        #installDependencies() {
                const deps = this.instructions?.depends;
                if (!Array.isArray(deps)) return;
                if (deps.length === 0) return true;

                const programs = new Programs(this.configs);
                const installCmd = ShellUtils.getPackageInstallCommand();

                for (const dep of deps) {
                        //
                        // 1. Dependency already available in the system PATH
                        //

                        if (ShellUtils.cmdExists(dep)) {
                                ShellUtils.log(
                                        'info',
                                        `Dependency ${dep}: EXISTS (system)`,
                                );
                                continue;
                        }

                        //
                        // 2. Dependency is registered inside Iampkg Programs
                        //

                        if (programs.programExists(dep)) {
                                ShellUtils.log(
                                        'info',
                                        `Dependency ${dep}: installing via Iampkg...`,
                                );

                                const program = programs.createProgram(dep);

                                try {
                                        program.install();
                                } catch (error) {
                                        ShellUtils.log(
                                                'error',
                                                `Dependency ${dep}: INSTALL FAILED via Iampkg`,
                                        );
                                        throw error;
                                }

                                // Verify command becomes available afterwards
                                if (ShellUtils.cmdExists(dep)) {
                                        ShellUtils.log(
                                                'success',
                                                `Dependency ${dep}: INSTALLED (Iampkg)`,
                                        );
                                        continue;
                                }

                                throw new Error(
                                        `Dependency "${dep}" was installed via Iampkg but command is still not available`,
                                );
                        }

                        //
                        // 3. Fallback → use system package manager
                        //

                        if (!installCmd) {
                                throw new Error(
                                        `Dependency "${dep}" is missing, not available in Programs, and no package manager is detected`,
                                );
                        }

                        ShellUtils.log(
                                'info',
                                `Dependency ${dep}: installing via package manager...`,
                        );

                        try {
                                execSync(`${installCmd} ${dep}`, {
                                        stdio: this.configs.stdio,
                                });
                                ShellUtils.log(
                                        'success',
                                        `Dependency ${dep}: INSTALLED (package manager)`,
                                );
                        } catch (error) {
                                ShellUtils.log(
                                        'warn',
                                        `Dependency ${dep}: INSTALL FAILED (package manager)`,
                                );
                                throw error;
                        }
                }

                return true;
        }

        /**
         * Normalize instruction type names for log output.
         *
         * Rules:
         * - Leading `~` (internal type marker) is removed.
         * - First character is capitalized.
         *
         * Examples:
         *   "~install"  → "Install"
         *   "download"  → "Download"
         *   "build"     → "Build"
         *
         * @param {string} str Raw instruction type.
         * @returns {string} Normalized type name for logs.
         */
        #normalizeTypeNameForLog(str) {
                // Remove internal prefix marker
                if (str.startsWith('~')) {
                        str = str.slice(1);
                }

                // Empty string → nothing to normalize
                if (str.length === 0) return str;

                // Capitalize first letter
                return str[0].toUpperCase() + str.slice(1);
        }

        /**
         * Execute an instruction group (download, build, install, etc.).
         *
         * Special internal groups:
         * - `~install`  → link all executables produced by the build
         * - `~depends`  → install declared dependencies before main phases
         *
         * Normal groups:
         * - Any key inside `this.instructions` containing an array of shell commands.
         *
         * @param {string} type Instruction group name.
         * @returns {boolean} True on success, false on failure.
         * @throws {Error} If the executed script fails and `stopOnError` is enabled.
         */
        runInstructions(type) {
                //
                // 1. Handle internal instruction types
                //

                // Executable-install phase
                if (type === '~install') {
                        const result = this.#linkExecutables();
                        ShellUtils.log('info', 'Install phase finished');
                        return result;
                }

                // Dependency-resolution phase
                if (type === '~depends') {
                        const result = this.#installDependencies();
                        ShellUtils.log('info', 'Dependencies phase finished');
                        return result;
                }

                //
                // 2. Load user-defined instruction group
                //

                const list = this.instructions[type];

                // No instructions → treated as successful no-op
                if (list === undefined || list === null) return true;

                // Invalid type → cannot run
                if (!Array.isArray(list)) return false;

                // Empty instruction array → nothing to do
                if (list.length === 0) return true;

                //
                // 3. Validate execution base path
                //

                const base = this.#ensureExecutionPath();
                if (!base) return false;

                //
                // 4. Filter instruction list (platform / arch conditions)
                //

                const filtered = this.#filterCommands(list);

                //
                // 5. Build executable script block
                //

                const script = filtered.join('\n');

                //
                // 6. Execute the script in the program directory
                //

                try {
                        execSync(script, {
                                cwd: base,
                                shell: '/bin/sh',
                                stdio: this.configs.stdio,
                        });

                        ShellUtils.log(
                                'info',
                                `${this.#normalizeTypeNameForLog(type)} phase finished successfully`,
                        );

                        return true;
                } catch (error) {
                        //
                        // 7. Handle execution errors
                        //

                        if (this.configs.stopOnError) {
                                throw new Error(
                                        'Instruction script failed: ' +
                                        error.message,
                                );
                        }

                        ShellUtils.log(
                                'warn',
                                `${this.#normalizeTypeNameForLog(type)} phase failed`,
                        );

                        return false;
                }
        }

        /**
         * Execute the full installation pipeline in strict order:
         *
         * 1. (Optional) Resolve dependencies (`~depends`) unless skipdepends = true
         * 2. Download sources (`download`)
         * 3. Build the project (`build`)
         * 4. Install executables (`~install`)
         * 5. (Optional) Run cleanup (`clear`) if autoclear !== false
         *
         * @returns {boolean} True when all phases complete successfully.
         * @throws {Error} If any phase returns a failure result.
         */
        install() {
                // Optional dependency phase
                if (this.configs.skipdepends !== true) {
                        if (!this.runInstructions('~depends')) {
                                throw new Error('Dependencies phase failed');
                        }
                }

                if (!this.runInstructions('download')) {
                        throw new Error('Download phase failed');
                }

                if (!this.runInstructions('build')) {
                        throw new Error('Build phase failed');
                }

                if (!this.runInstructions('~install')) {
                        throw new Error('Executable install phase failed');
                }

                // Optional clear phase
                if (this.configs.autoclear !== false) {
                        if (!this.runInstructions('clear')) {
                                throw new Error('Clear phase failed');
                        }
                }

                return true;
        }

        /**
         * Uninstall the program.
         *
         * Steps:
         * 1. Remove all installed executable symlinks.
         * 2. Run program-specific uninstall instructions (if defined).
         *
         * @returns {boolean} Always returns true if uninstall completes.
         * @throws {Error} If execution path is missing or uninstall script fails.
         */
        uninstall() {
                const base = this.#ensureExecutionPath();
                if (!base) {
                        throw new Error(
                                'Execution path not found for uninstall',
                        );
                }

                // 1. Remove executable links
                const execList = this.#filterCommands(
                        this.instructions.executables || [],
                );

                for (let exePath of execList) {
                        if (exePath.startsWith('./')) {
                                exePath = exePath.slice(2);
                        }

                        const exeName = path.basename(exePath);
                        const linkPath = path.join(
                                this.configs.binPath,
                                exeName,
                        );

                        try {
                                fs.unlinkSync(linkPath); // ignore if link missing
                        } catch { }
                }

                // 2. Run program-specific uninstall script (if provided)
                if (Array.isArray(this.instructions.uninstall)) {
                        const ok = this.runInstructions('uninstall');
                        if (!ok) {
                                throw new Error(
                                        'Program uninstall script failed',
                                );
                        }
                }

                return true;
        }
}
