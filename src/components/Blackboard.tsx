// components/Blackboard.tsx
interface BlackboardProps {
  fileName: string;
  snippet: string;
}

export function Blackboard({ fileName, snippet }: BlackboardProps) {
  return (
    <div className="anna-blackboard">
      <div className="anna-blackboard-header">
        <span className="anna-blackboard-pin" aria-hidden="true" />
        <span className="anna-blackboard-filename">{fileName}</span>
      </div>
      <p className="anna-blackboard-text">{snippet}</p>
    </div>
  );
}
