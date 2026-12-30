export function createMissionPanel(root) {
  const panel = document.createElement('aside');
  panel.className = 'mission';
  panel.innerHTML = `
    <h2>Survey flight</h2>
    <p>Follow the river and photograph the five markers.</p>
    <progress max="5" value="0"></progress>
    <ol>${['Mill', 'Bridge', 'Ford', 'Tower', 'Dam'].map((name) => `<li>${name}</li>`).join('')}</ol>`;
  root.append(panel);
  const bar = panel.querySelector('progress');
  let shown = -1;
  return {
    update(progress) {
      if (progress === shown) return;
      shown = progress;
      bar.value = progress;
    },
  };
}
