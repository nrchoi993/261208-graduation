import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { passwordDigest } from "../server/teacher-auth.mjs";

if (!process.stdin.isTTY) {
  process.stderr.write("Please run this command in a terminal.\n");
  process.exit(1);
}
const silent = new Writable({ write(_chunk, _encoding, done) { done(); } });
const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
let password;
try {
  process.stdout.write("초기 교사 비밀번호를 입력하세요. 입력 내용은 화면에 표시되지 않습니다.\n");
  password = await rl.question("");
} finally {
  rl.close();
}
if (!password || password.length < 7 || password.length > 128) {
  process.stderr.write("비밀번호는 7자 이상 128자 이하로 입력해 주세요.\n");
  process.exit(1);
}
const salt = randomBytes(16);
const digest = await passwordDigest(password, salt);
const hash = "v1." + salt.toString("hex") + "." + digest.toString("hex");
password = undefined;
process.stdout.write("\nTEACHER_PASSWORD_HASH=" + hash + "\nSESSION_SECRET=" + randomBytes(32).toString("base64url") + "\n");
