// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 설치 기록이 표시하는 프로그램 유무와 과거의 비활성 표시만 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import { soulRoot, readReceipt } from './paths.mjs';

export const KNOWN_AGENTS = ['claude', 'codex'];

const AGENT_SHIMS = {
  claude: { envName: 'CLAUDE_CONFIG_DIR', envDir: 'claude', tool: 'claude' },
  codex: { envName: 'CODEX_HOME', envDir: 'codex', tool: 'codex' },
};
/** receipt.installed 에 존재하지만 active:false 인 에이전트들(= 잠든 에이전트). 영수증이 없으면 빈 목록.
 *  GET /api/agents/sleeping · 'agents' 방송이 싣는다 — Face 가 "Codex 는 잠들어 있음" 안내를 그린다(2026-09-23). */
export function sleepingAgents(receipt = readReceipt()) {
  if (!receipt?.installed) return [];
  return KNOWN_AGENTS.filter((a) => receipt.installed[a] && receipt.installed[a].active === false);
}

export function activeAgentsMap(AGENTS, receipt) { // eslint-disable-line no-unused-vars
  return AGENTS;
}

/** 그 에이전트의 실행 파일(설치기가 놓는 전달 .cmd). 심은 이 파일을 부르므로, 없으면 깨워도 켜지지 않는다. */
export function toolCmdPath(root, agent) {
  const { tool } = AGENT_SHIMS[agent];
  return path.join(root, '_agent', 'shared', 'tools', tool, `${tool}.cmd`);
}

/** 영수증이 있는 설치본에서 프로그램 자체가 아직 없는 에이전트(예: 2.0.37 이하 코덱스 단독 설치의 Claude). */
export function missingAgents(receipt = readReceipt(), root = soulRoot()) {
  if (!receipt) return [];
  return KNOWN_AGENTS.filter((a) => !fs.existsSync(toolCmdPath(root, a)));
}

export function agentStatus(receipt = readReceipt(), root = soulRoot()) {
  return { accounts: null, missing: missingAgents(receipt, root), sleeping: sleepingAgents(receipt) };
}
