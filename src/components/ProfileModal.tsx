// components/ProfileModal.tsx
import { useState } from "react";
import type { UserProfile } from "../profile";

interface ProfileModalProps {
  initial: UserProfile | null;
  onClose: () => void;
  onSave: (profile: UserProfile) => void;
}

export function ProfileModal({ initial, onClose, onSave }: ProfileModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [age, setAge] = useState(initial?.age ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");

  function handleSave() {
    if (!name.trim()) return;
    onSave({ name: name.trim(), age: age.trim(), email: email.trim() });
  }

  return (
    <div className="anna-modal-overlay" onClick={onClose}>
      <div className="anna-glass-card anna-profile-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="anna-modal-title">Tell Anna about you</h3>
        <p className="anna-modal-sub">This helps her talk to you like she actually knows you.</p>

        <label className="anna-field-label" htmlFor="profile-name">
          Name
        </label>
        <input
          id="profile-name"
          className="anna-field-input"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <label className="anna-field-label" htmlFor="profile-age">
          Age
        </label>
        <input
          id="profile-age"
          className="anna-field-input"
          placeholder="Your age"
          inputMode="numeric"
          value={age}
          onChange={(e) => setAge(e.target.value)}
        />

        <label className="anna-field-label" htmlFor="profile-email">
          Email
        </label>
        <input
          id="profile-email"
          className="anna-field-input"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <div className="anna-modal-actions">
          <button className="anna-btn anna-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="anna-btn anna-btn--primary" onClick={handleSave} disabled={!name.trim()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}