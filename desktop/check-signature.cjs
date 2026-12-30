// electron-builder afterAllArtifactBuild hook: check the Windows installer's signature.
//
// An unsigned installer makes Windows show the blue "Windows protected your
// PC" screen (SmartScreen) to everyone who downloads it. This prints whether
// each built .exe is signed, so an unsigned one is not uploaded by mistake.
// Signing is set up in electron-builder.env (see electron-builder.env.example).
//
// Also runs on its own: node desktop/check-signature.cjs <installer.exe> ...
"use strict";
const { execFileSync } = require("node:child_process");
const path = require("node:path");

/** Authenticode status of a file ("Valid", "NotSigned", ...) and its signer. */
function signatureOf(file) {
  const script =
    "$s = Get-AuthenticodeSignature -LiteralPath $env:SIGNED_FILE; " +
    "[string]$s.Status + '|' + [string]$s.SignerCertificate.Subject";
  const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, SIGNED_FILE: file },
    encoding: "utf8",
  }).trim();
  const [status, signer] = out.split("|");
  return { status, signer };
}

function report(files) {
  let unsigned = 0;
  for (const file of files) {
    let result;
    try {
      result = signatureOf(file);
    } catch (e) {
      console.warn(`  • Could not check the signature of ${path.basename(file)}: ${e.message}`);
      continue;
    }
    if (result.status === "Valid") {
      console.log(`  • ${path.basename(file)} is signed by ${result.signer}`);
    } else {
      unsigned++;
      console.warn(
        [
          "",
          "  ****************************************************************",
          `  ${path.basename(file)} is NOT signed (${result.status}).`,
          "  Windows will show the blue \"Windows protected your PC\" screen",
          "  to everyone who downloads it. To sign it, copy",
          "  electron-builder.env.example to electron-builder.env, fill in",
          "  your certificate, and build again (see START-HERE.md).",
          "  ****************************************************************",
          "",
        ].join("\n"),
      );
    }
  }
  return unsigned;
}

exports.default = async function checkSignature(buildResult) {
  if (process.platform !== "win32") return [];
  const installers = buildResult.artifactPaths.filter((p) => p.toLowerCase().endsWith(".exe"));
  if (installers.length) report(installers);
  return [];
};

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("Usage: node desktop/check-signature.cjs <installer.exe> ...");
    process.exit(2);
  }
  process.exit(report(files) ? 1 : 0);
}
