import { execSync } from 'child_process';
import readline from 'readline';
import chalk from 'chalk';

/**
 * Utility class for shell-related helpers.
 * Provides logging, command detection, fzf integration,
 * OS/ARCH detection, and package manager resolution.
 */
export class ShellUtils {
        // For checking weather logs can be printed or not
        static ENABLE_LOGS = true;

        /**
         * Run fzf on a list of items.
         *
         * @param {string|string[]} input Array of items or newline-separated string.
         * @param {string} [prompt='> '] Prompt text.
         * @returns {string|null} Selected value or null on cancel.
         */
        static fzf(input, prompt = '> ') {
                const list = Array.isArray(input)
                        ? input.join('\n')
                        : String(input);

                try {
                        const out = execSync(
                                `printf "%s\n" "${list}" | fzf --prompt="${prompt}"`,
                                {
                                        encoding: 'utf-8',
                                        stdio: ['pipe', 'pipe', 'inherit'],
                                },
                        );
                        const result = out.trim();
                        return result.length > 0 ? result : null;
                } catch {
                        return null;
                }
        }

        /**
         * Ask user a question and return the answer as a Promise.
         *
         * @param {string} question
         * @returns {Promise<string>}
         */
        static ask(question) {
                return new Promise((resolve) => {
                        const rl = readline.createInterface({
                                input: process.stdin,
                                output: process.stdout,
                        });

                        rl.question(question, (ans) => {
                                rl.close();
                                resolve(ans.trim());
                        });
                });
        }

        /**
         * Unified console logger with timestamp.
         * If type starts with "#" it is treated as a color code.
         *
         * @param {'info'|'success'|'error'|'warn'|string} type Log level or a hex color.
         * @param {string} msg Message to show.
         */
        static log(type, msg) {
                if (!ShellUtils.ENABLE_LOGS) return;

                const now = new Date();
                const hh = String(now.getHours()).padStart(2, '0');
                const mm = String(now.getMinutes()).padStart(2, '0');
                const ss = String(now.getSeconds()).padStart(2, '0');
                const time = chalk.gray(`[${hh}:${mm}:${ss}]`);

                // ──────────────────────────────────────────────
                // 1. Hex-color logger mode (#RRGGBB)
                // ──────────────────────────────────────────────
                if (typeof type === 'string' && type.startsWith('#')) {
                        const color = chalk.hex(type);
                        const tag = chalk.black.bgHex(type)(' PM ');
                        console.log(`${tag} ${time} ${color(msg)}`);
                        return;
                }

                // ──────────────────────────────────────────────
                // 2. Standard logger modes
                // ──────────────────────────────────────────────
                let tag;
                let text;

                switch (type) {
                        case 'success':
                                tag = chalk.black.bgGreen(' PM ');
                                text = chalk.greenBright(msg);
                                break;

                        case 'error':
                                tag = chalk.black.bgRed(' PM ');
                                text = chalk.redBright(msg);
                                break;

                        case 'warn':
                                tag = chalk.black.bgYellow(' PM ');
                                text = chalk.yellowBright(msg);
                                break;

                        default: // info
                                tag = chalk.black.bgHex('#4682b4')(' PM ');
                                text = chalk.cyanBright(msg);
                }

                console.log(`${tag} ${time} ${text}`);
        }

        /**
         * Execute a shell command and return trimmed stdout.
         *
         * @param {string} command Shell command.
         * @returns {string|null} Command output or null on failure.
         */
        static run(command) {
                try {
                        return execSync(command, {
                                encoding: 'utf-8',
                                stdio: ['pipe', 'pipe', 'inherit'],
                        }).trim();
                } catch {
                        return null;
                }
        }

        /**
         * Check if a command exists in system PATH.
         *
         * @param {string} cmd Command name.
         * @returns {boolean}
         */
        static commandExists(cmd) {
                try {
                        execSync(`command -v ${cmd}`, { stdio: 'ignore' });
                        return true;
                } catch {
                        return false;
                }
        }

        /**
         * Alias for commandExists (kept for backwards compatibility).
         *
         * @param {string} cmd
         * @returns {boolean}
         */
        static cmdExists(cmd) {
                try {
                        execSync(`command -v ${cmd}`, { stdio: 'ignore' });
                        return true;
                } catch {
                        return false;
                }
        }

        /**
         * Detect OS family.
         * - linux
         * - bsd (FreeBSD/OpenBSD/NetBSD)
         *
         * @returns {string|undefined}
         */
        static getOSFamily() {
                const p = process.platform;
                if (p === 'linux') return 'linux';
                if (p === 'freebsd' || p === 'openbsd' || p === 'netbsd')
                        return 'bsd';
                return undefined;
        }

        /**
         * Detect and return available system package manager.
         *
         * @returns {string|null} Package manager command or null.
         */
        static detectPackageInstaller() {
                if (ShellUtils.cmdExists('apt-get')) return 'apt-get';
                if (ShellUtils.cmdExists('apt')) return 'apt';
                if (ShellUtils.cmdExists('pacman')) return 'pacman';
                if (ShellUtils.cmdExists('dnf')) return 'dnf';
                if (ShellUtils.cmdExists('yum')) return 'yum';
                if (ShellUtils.cmdExists('zypper')) return 'zypper';
                if (ShellUtils.cmdExists('pkg')) return 'pkg';
                if (ShellUtils.cmdExists('pkg_add')) return 'pkg_add';
                if (ShellUtils.cmdExists('nix-env')) return 'nix';
                return null;
        }

        /**
         * Construct a proper install command for detected package manager.
         *
         * @returns {string|null} Full install command prefix or null.
         */
        static getPackageInstallCommand() {
                const pm = this.detectPackageInstaller();
                if (!pm) return null;

                switch (pm) {
                        case 'apt-get':
                                return 'sudo apt-get install -y';
                        case 'apt':
                                return 'sudo apt install -y';
                        case 'pacman':
                                return 'sudo pacman -S --noconfirm';
                        case 'dnf':
                                return 'sudo dnf install -y';
                        case 'yum':
                                return 'sudo yum install -y';
                        case 'zypper':
                                return 'sudo zypper install -y';
                        case 'pkg':
                                return 'sudo pkg install -y';
                        case 'pkg_add':
                                return 'sudo pkg_add';
                        case 'nix':
                                return 'nix-env -i';
                        default:
                                return null;
                }
        }

        /**
         * Detect CPU architecture family.
         *
          Mapping:
         *  ia32       → x86
         *  x64        → x64
         *  arm, armvX → arm
         *  arm64      → arm64
         *  riscv64    → riscv
         *
         * @returns {string|undefined}
         */
        static getArchFamily() {
                const a = process.arch;

                if (a === 'ia32') return 'x86';
                if (a === 'x64' || a === 'amd64') return 'x64';
                if (a === 'arm' || a === 'armv6l' || a === 'armv7l')
                        return 'arm';
                if (a === 'arm64' || a === 'aarch64') return 'arm64';
                if (a === 'riscv64') return 'riscv';

                return undefined;
        }
}
