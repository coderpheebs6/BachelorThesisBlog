// Prints the ACCESS_CODE_HASH value for a new access code.
// Usage: npm run hash-code   (asks for the code, so it does not end up in your shell history)
const readline = require("node:readline");
const { hashAccessCode } = require("./access-code");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question("New access code: ", code => {
  rl.close();
  if (code.trim().length < 8) {
    console.error("Use at least 8 characters.");
    process.exit(1);
  }
  console.log(`\nACCESS_CODE_HASH=${hashAccessCode(code.trim())}`);
});
