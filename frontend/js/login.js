"use strict";

const $ = (s) => document.querySelector(s);

function setStatus(msg, kind = "") {
  const el = $("#status");
  el.textContent = msg;
  el.className = `status ${kind}`.trim();
}

function setFieldError(id, msg) {
  $(`#err-${id}`).textContent = msg || "";
}

function validateForm() {
  setFieldError("identifier", "");
  setFieldError("password", "");

  const id = window.HFValid.classifyIdentifier($("#identifier").value);
  if (!id.ok) {
    setFieldError("identifier", id.error);
    return null;
  }
  const pw = $("#password").value;
  if (!pw) {
    setFieldError("password", "Password is required");
    return null;
  }
  return { identifier: id.value, password: pw };
}

async function onSubmit(e) {
  e.preventDefault();
  const payload = validateForm();
  if (!payload) return;

  const btn = $("#submit");
  btn.disabled = true;
  setStatus("Signing in…");

  try {
    await window.HF.apiJson("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    window.location.href = "/app";
  } catch (err) {
    setStatus(err.message || "Sign-in failed", "bad");
    btn.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("#loginForm").addEventListener("submit", onSubmit);
});
