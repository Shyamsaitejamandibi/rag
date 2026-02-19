import * as readline from "readline";
import { Orchestrator } from "./Orchestrator";

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const orchestrator = new Orchestrator();

  console.log("\n╔══════════════════════════════════════════╗");
  console.log("║   🌍 Smart Travel Companion             ║");
  console.log("║   AI Intelligence Layer Prototype        ║");
  console.log("║   RAG-Powered Context Management         ║");
  console.log("║                                          ║");
  console.log("║   Type /help for commands                ║");
  console.log("║   Type 'exit' to quit                    ║");
  console.log("╚══════════════════════════════════════════╝\n");

  const prompt = () => {
    rl.question("You > ", async (input) => {
      if (!input || input.toLowerCase() === "exit") {
        console.log("\nGoodbye! Safe travels! ✈️🏨\n");
        rl.close();
        return;
      }

      const response = await orchestrator.processMessage(input);
      console.log(`\nAssistant > ${response}\n`);
      prompt();
    });
  };

  prompt();
}

main();
