import styles from "../admin.module.css";

const AGENTS = [
  { name: "Conductor", line: "Keeps the round moving and the group friendly.", signal: false },
  { name: "Matchmaker", line: "Draws the names and keeps the pairs quiet.", signal: false },
  { name: "Interviewer", line: "Asks what would make them smile.", signal: false },
  { name: "Gift Scout", line: "Finds ideas inside the budget.", signal: false },
  { name: "Treasurer", line: "Tracks budget signals for the workshop.", signal: false },
  { name: "Guardian", line: "Blocks leaks before they leave the building.", signal: true },
  { name: "Santa", line: "Marks the exchange finished when the host closes it.", signal: false }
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
