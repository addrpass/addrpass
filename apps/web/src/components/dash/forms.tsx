"use client";

import { useState } from "react";
import * as api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Dialog, SCOPES, SCOPE_HELP, SCOPE_NAME, msg } from "./ui";

const EMPTY = { label: "", line1: "", line2: "", city: "", state: "", post_code: "", country: "", phone: "" };

export function AddressDialog({ address, onClose, onSaved }: { address?: api.Address; onClose: () => void; onSaved: () => void }) {
  const { token } = useAuth();
  const [form, setForm] = useState(address ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, (address as Record<string, unknown>)[k] ?? ""])) } as typeof EMPTY : EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const data = { ...form, country: form.country.toUpperCase() };
      if (address) await api.updateAddress(token, address.id, data);
      else await api.createAddress(token, data);
      onSaved();
      onClose();
    } catch (err) {
      setError(msg(err, "The address could not be saved."));
      setBusy(false);
    }
  };

  return (
    <Dialog title={address ? "Edit address" : "New address"} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {error && <p role="alert" className="notice-err col-span-2">{error}</p>}
        <label className="field col-span-2">Label<input className="input" placeholder="Home" value={form.label} onChange={set("label")} /></label>
        <label className="field col-span-2">Address line 1<input className="input" required autoComplete="address-line1" value={form.line1} onChange={set("line1")} /></label>
        <label className="field col-span-2">Address line 2 (optional)<input className="input" autoComplete="address-line2" value={form.line2} onChange={set("line2")} /></label>
        <label className="field">Postcode<input className="input" required autoComplete="postal-code" value={form.post_code} onChange={set("post_code")} /></label>
        <label className="field">City<input className="input" required autoComplete="address-level2" value={form.city} onChange={set("city")} /></label>
        <label className="field">State or region (optional)<input className="input" autoComplete="address-level1" value={form.state} onChange={set("state")} /></label>
        <label className="field">Country code<input className="input uppercase" required maxLength={2} placeholder="NL" autoComplete="country" value={form.country} onChange={set("country")} /></label>
        <label className="field col-span-2">Phone (optional)<input className="input" type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} /></label>
        <p className="col-span-2 text-[13px] text-fg-3">The address is encrypted before it is stored.{address ? " Passes already issued show the new address." : ""}</p>
        <button type="submit" className="btn col-span-2" disabled={busy}>{busy ? "Saving…" : "Save address"}</button>
      </form>
    </Dialog>
  );
}

export function PassDialog({ addresses, initial, onClose, onCreated }: { addresses: api.Address[]; initial?: string; onClose: () => void; onCreated: (s: api.Share) => void }) {
  const { token } = useAuth();
  const [addressId, setAddressId] = useState(initial || addresses[0]?.id || "");
  const [scope, setScope] = useState<api.ShareScope>("delivery");
  const [days, setDays] = useState("14");
  const [max, setMax] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const input: api.CreateShareInput = { address_id: addressId, access_type: "public", scope };
      if (days) input.expires_at = new Date(Date.now() + Number(days) * 86400000).toISOString();
      if (max) input.max_accesses = Number(max);
      if (pin) input.pin = pin;
      const resp = await api.createShare(token, input);
      onCreated(resp.share);
      onClose();
    } catch (err) {
      setError(msg(err, "The pass could not be created."));
      setBusy(false);
    }
  };

  return (
    <Dialog title="New pass" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {error && <p role="alert" className="notice-err col-span-2">{error}</p>}
        <label className="field col-span-2">
          Address
          <select className="input" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
            {addresses.map((a) => <option key={a.id} value={a.id}>{a.label || a.line1}</option>)}
          </select>
        </label>
        <label className="field col-span-2">
          Scope
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as api.ShareScope)}>
            {SCOPES.map((s) => <option key={s} value={s}>{SCOPE_NAME[s]}: {SCOPE_HELP[s].toLowerCase()}</option>)}
          </select>
        </label>
        <label className="field">
          Expires
          <select className="input" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="1">In 1 day</option>
            <option value="7">In 7 days</option>
            <option value="14">In 14 days</option>
            <option value="30">In 30 days</option>
            <option value="">Never</option>
          </select>
        </label>
        <label className="field">Access limit (optional)<input className="input" type="number" min={1} placeholder="No limit" value={max} onChange={(e) => setMax(e.target.value)} /></label>
        <label className="field col-span-2">PIN (optional)<input className="input font-mono" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
        <button type="submit" className="btn col-span-2" disabled={busy || !addressId}>{busy ? "Creating…" : "Create pass"}</button>
      </form>
    </Dialog>
  );
}
