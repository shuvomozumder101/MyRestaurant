"use client";

import { useCallback, useEffect, useState } from "react";
import {
  cleanPhone,
  getOrder,
  getOrderPhone,
  saveOrderPhone,
  type OrderView,
} from "./checkout";

const FINISHED = ["Completed", "Cancelled"];

// Loads an order with the phone number saved on this phone.
// If there is no saved phone, the page asks the customer to type it.
export function useOrder(orderNumber: string, pollMs = 0) {
  const [phone, setPhone] = useState<string | null>(null);
  const [phoneChecked, setPhoneChecked] = useState(false);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setPhone(getOrderPhone(orderNumber));
    setPhoneChecked(true);
  }, [orderNumber]);

  const reload = useCallback(async () => {
    if (!phone) return;
    try {
      setOrder(await getOrder(orderNumber, phone));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the order");
    } finally {
      setLoading(false);
    }
  }, [orderNumber, phone]);

  useEffect(() => {
    if (phone) {
      reload();
    } else if (phoneChecked) {
      setLoading(false);
    }
  }, [phone, phoneChecked, reload]);

  // refresh while the order is still moving (status changes from the kitchen)
  const finished = order ? FINISHED.includes(order.status) : false;
  useEffect(() => {
    if (!pollMs || !phone || finished) return;
    const t = setInterval(reload, pollMs);
    return () => clearInterval(t);
  }, [pollMs, phone, finished, reload]);

  function submitPhone(value: string) {
    const cleaned = cleanPhone(value);
    saveOrderPhone(orderNumber, cleaned);
    setError("");
    setLoading(true);
    setPhone(cleaned);
  }

  return {
    order,
    error,
    loading,
    needsPhone: phoneChecked && (!phone || (!order && Boolean(error))),
    submitPhone,
    reload,
  };
}