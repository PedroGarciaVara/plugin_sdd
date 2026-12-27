const form = document.getElementById("registro-form");
const list = document.getElementById("registros");
const error = document.getElementById("error");

async function loadRecords() {
  const response = await fetch("/api/registros");
  if (!response.ok) {
    throw new Error("No se pudieron cargar los registros.");
  }
  const records = await response.json();
  list.replaceChildren();
  for (const record of records) {
    const item = document.createElement("li");
    item.textContent = `${record.id} - ${record.nombre} - ${record.email}`;
    list.appendChild(item);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const response = await fetch("/api/registros", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: form.elements.nombre.value,
        email: form.elements.email.value,
      }),
    });
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || "No se pudo guardar el registro.");
    }
    form.reset();
    await loadRecords();
  } catch (failure) {
    error.textContent = failure.message || "No se pudo guardar el registro.";
  } finally {
    button.disabled = false;
  }
});

loadRecords().catch(() => {
  error.textContent = "No se pudieron cargar los registros.";
});
