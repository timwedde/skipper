<template>
  <section class="placeholder-page">
    <p class="eyebrow">Console</p>
    <h1>Console view is staged.</h1>
    <p>
      This tab will become a read-only stream first using `notify_gcode_response`, then later
      support command entry with `printer.gcode.script`.
    </p>

    <article class="placeholder-terminal">
      <code>&gt; connect printer</code>
      <code>// Waiting for live gcode stream</code>
    </article>
  </section>
</template>

<style scoped>
.placeholder-page {
  display: grid;
  gap: 1rem;
  padding-top: 0.75rem;
}

.eyebrow {
  margin: 0;
  color: #56f07d;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

h1,
p {
  margin: 0;
}

p {
  color: #a8b2cf;
}

.placeholder-terminal {
  display: grid;
  gap: 0.6rem;
  padding: 1.2rem;
  border: 1px solid rgba(112, 130, 168, 0.16);
  border-radius: 1.4rem;
  background: rgba(10, 13, 21, 0.98);
}

code {
  color: #d9dff1;
}
</style>
