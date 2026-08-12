// extension/options.js
//
// Everything here is stored in chrome.storage.local — scoped to this
// extension, on this device. It's a separate store from the main
// Anna web app's localStorage (different origin entirely), so for
// now these are two independent places to tell Anna who you are.
// Worth unifying later if that duplication gets annoying.

const apiKeyInput = document.getElementById("api-key");
const nameInput = document.getElementById("name");
const ageInput = document.getElementById("age");
const emailInput = document.getElementById("email");
const saveBtn = document.getElementById("save-btn");
const savedLabel = document.getElementById("saved");

init();

async function init() {
  const { annaGeminiApiKey, annaProfile } = await chrome.storage.local.get([
    "annaGeminiApiKey",
    "annaProfile",
  ]);

  if (annaGeminiApiKey) apiKeyInput.value = annaGeminiApiKey;

  if (annaProfile) {
    nameInput.value = annaProfile.name || "";
    ageInput.value = annaProfile.age || "";
    emailInput.value = annaProfile.email || "";
  }
}

saveBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({
    annaGeminiApiKey: apiKeyInput.value.trim(),
    annaProfile: {
      name: nameInput.value.trim(),
      age: ageInput.value.trim(),
      email: emailInput.value.trim(),
    },
  });

  savedLabel.textContent = "Saved.";
  window.setTimeout(() => {
    savedLabel.textContent = "";
  }, 1800);
});
