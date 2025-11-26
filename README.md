# Iampkg

**iampkg** is a minimal, portable package manager that builds programs from source using simple, declarative JSON instruction files.
It installs nothing system-wide and keeps every program fully isolated.

It also installs each program in a self-contained directory structure, so the entire folder can be copied to any Linux or BSD system and used immediately.
All binaries remain fully functional on the new system as long as the target OS/architecture matches, making iampkg installations portable and reusable across machines.

(README is not fully ready, run `iampkg help` to see all available options or run `iampkg` without help option)

---

## How it works

Each program is compiled into a platform‑specific directory:

```
programs/<osFamily>/<archFamily>/
```

iampkg automatically detects:

- **OS families:** `linux`, `bsd`
- **ARCH families:** `x86`, `x64`, `arm`, `arm64`, `riscv`

Executables are exposed through clean **symlinks** or **wrapper scripts** placed in your personal `bin/`, keeping the global system untouched.

---

## Instruction format

Every package is defined by a simple JSON file using clear build phases:

- `depends`
- `download`
- `build`
- `install`
- `executables`

No scripting languages or large build systems — only explicit commands.

---

## Conditional commands (@[])

iampkg supports inline conditional tags:

```
@[linux]
@[bsd]
@[x64]
@[arm64]
@[linux, x64]
```

These allow a single JSON recipe to support multiple platforms cleanly.  
Commands containing conditions that don’t match the current system are automatically skipped.

---

## Why iampkg?

- **Portable** — works fully inside a local directory; can be moved across machines.
- **Reproducible** — each OS/ARCH build is stored separately and never mixed.
- **Transparent** — every step is visible, controlled, and predictable.
- **Minimalistic** — no global installation, no root permissions (except dependency install).
- **Flexible** — JSON instructions with conditional blocks make complex multi-platform logic easy.

iampkg is designed for people who want **full control**, clean architecture separation, and a simple but powerful source‑based build pipeline.

**Created:** 2025

## Project Resources

- [Github Repo](https://github.com/rezocrypt/iampkg)

# Getting Started

To get a local copy up and running follow these simple example steps.

## Prerequisites

You need to have the following things installed on your pc.

- Install node from official website.
- Install `npm`.
- Install `git` (please).

## Installation

Here are steps to download, build and install the following software.

1. Clone the repo

```sh
git clone https://github.com/rezocrypt/iampkg
```

2. Go to the directory

```sh
cd iampkg
```

3. Install required packages.

```sh
npm install
```

4. Install the project to the system if needed.

```sh
make install
```

6. Run the project

```sh
npm run dev
```

# Usage

Use this space to show useful examples of how a project can be used. Additional screenshots, code examples and demos work well in this space. You may also link to more resources.

# License

Iampkg codebase is licensed under GNU GPL v3 license. Please refer to the LICENSE.txt file for detailed information.

# Contributing

Contributions are what make the open source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

If you have a suggestion that would make this better, please fork the repo and create a pull request. You can also simply open an issue with the tag "enhancement".
Don't forget to give the project a star! Thanks again!

1. Fork the Project
2. Create your Feature Branch
3. Commit your Changes
4. Push to the Branch
5. Open a Pull Request

## Top Contributors

- [Rezocrypt](https://github.com/rezocrypt) - Original author of the project.

# Contact

- Me - [Telegram](https://t.me/rezocrypt) - rezocrypt@gmail.com
