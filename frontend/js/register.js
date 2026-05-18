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
  setFieldError("username", "");
  setFieldError("identifier", "");
  setFieldError("password", "");
  setFieldError("confirm", "");

  const u = window.HFValid.checkUsername($("#username").value);
  if (!u.ok) {
    setFieldError("username", u.error);
    return null;
  }
  const id = window.HFValid.classifyIdentifier($("#identifier").value);
  if (!id.ok) {
    setFieldError("identifier", id.error);
    return null;
  }
  const pw = $("#password").value;
  const pwCheck = window.HFValid.checkPassword(pw);
  if (!pwCheck.ok) {
    setFieldError("password", pwCheck.error);
    return null;
  }
  const confirm = $("#confirm").value;
  if (pw !== confirm) {
    setFieldError("confirm", "Passwords do not match");
    return null;
  }
  return { username: u.value, identifier: id.value, password: pw };
}

async function onSubmit(e) {
  e.preventDefault();
  const payload = validateForm();
  if (!payload) return;

  const btn = $("#submit");
  btn.disabled = true;
  setStatus("Creating your account…");

  try {
    await window.HF.apiJson("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    window.location.href = "/app";
  } catch (err) {
    setStatus(err.message || "Registration failed", "bad");
    btn.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("#registerForm").addEventListener("submit", onSubmit);
});
