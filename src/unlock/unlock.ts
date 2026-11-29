// Access code window. Plain browser script, wrapped in a block so its names stay local.
{
  const api = window.unlockApi;
  const form = document.getElementById("form") as HTMLFormElement;
  const input = document.getElementById("code") as HTMLInputElement;
  const go = document.getElementById("go") as HTMLButtonElement;
  const status = document.getElementById("status") as HTMLElement;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    go.disabled = true;
    const res = await api.submit(input.value);
    go.disabled = false;
    if (!res.ok) {
      status.textContent = res.error;
      input.select();
    }
  });
  document.getElementById("quit")!.addEventListener("click", () => api.quit());
}
