#!/usr/bin/env node
// NodeCode: thin shim over the opencode CLI loader. Keeps the binary name
// "nodecode" on PATH, forwards to the normal cached launcher.
require("./opencode.cjs")
