// profile.ts
export interface UserProfile {
  name: string;
  age: string;
  email: string;
}

const STORAGE_KEY = "anna-profile-v1";

export function loadProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export function saveProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // storage unavailable — profile just won't persist across reloads
  }
}