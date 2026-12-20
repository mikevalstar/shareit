import { ticket, worktreeAccess } from "./preview";

const access = worktreeAccess();
if (!access) throw new Error("Preview links require a local development worktree.");
const token = ticket(access.secret, process.argv[2] ?? "/admin");
console.log(`${access.origin}/dev/preview#${token}`);
