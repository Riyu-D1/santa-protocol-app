import styles from "../admin.module.css";

const AGENTS = [
  { name: "Conductor", line: "Runs the group, the poll and the deadlines.", signal: false },
  { name: "Matchmaker", line: "Draws the names and keeps the pairs quiet.", signal: false },
  { name: "Interviewer", line: "Asks what would make them smile.", signal: false },
  { name: "Gift Scout", line: "Finds ideas inside the budget.", signal: false },
  { name: "Treasurer", line: "Sends the pot card and watches it clear.", signal: false },
  { name: "Guardian", line: "Blocks leaks before they leave the building.", signal: true },
  { name: "Santa", line: "Reveals the pairs when the round is ready.", signal: false }
] as const;

export function AgentRoster() {
  return (
    <aside className={`${styles.roster} ${styles.card}`}>
      <h2 className={styles.kicker}>Agents</h2>
      <ul className={styles.stack}>
        {AGENTS.map((agent) => (
          <li key={agent.name} className={styles.agent}>
            <span className={agent.signal ? `${styles.dot} ${styles.dotSignal}` : styles.dot} aria-hidden="true" />
            <div>
              <p className={styles.agentName}>{agent.name}</p>
              <p className={styles.agentLine}>{agent.line}</p>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
