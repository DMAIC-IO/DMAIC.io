/**
 * D.Mike — Projektkalender: Termin-Formular.
 *
 * Der Dialog zeigt Beginn und Ende; das Kommando kennt Beginn und Dauer.
 * `TodoEventForm` bearbeitet einen Aufgabentermin: ohne Beschreibung und
 * Phase, die eine Aufgabe nicht hat. `saved` hat kein Feld im Dialog: Beginn
 * und Dauer beim Öffnen (`formDuration`).
 */
import { defineForm, text, date, time, phase, object, number } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { endTime, formDuration, ttm } from '../domain/layout.js';

const saved = () => object({ time: time({ step: 5 }), duration: number({ integer: true }) }, { nullable: true });

export const EventForm = defineForm({
  fields: {
    title: text({ trim: true, nonEmpty: true }),
    date: date(),
    time: time({ step: 5, default: '09:00' }),
    end: time({ step: 5, default: '10:00' }),
    saved: saved(),
    desc: text(),
    phase: phase(),
  },
  fromParams({ title = '', date: day = '', time: start = '09:00', duration = 60, desc = '', phase: p }) {
    return { title, date: day, time: start, end: endTime(ttm(start), duration), saved: { time: start, duration }, desc, ...(p === undefined ? {} : { phase: p }) };
  },
  toParams({ title, date: day, time: start, end, saved: opened, desc, phase: p }) {
    const duration = formDuration({ time: start, end, saved: opened });
    requireForm('end', end, duration > 0, `a time after ${start}`);
    return { title, date: day, time: start, duration, desc, phase: p };
  },
});

export const TodoEventForm = defineForm({
  fields: {
    title: text({ trim: true, nonEmpty: true }),
    date: date(),
    time: time({ step: 5, default: '09:00' }),
    end: time({ step: 5, default: '09:30' }),
    saved: saved(),
  },
  fromParams({ title = '', date: day = '', time: start = '09:00', duration = 30 }) {
    return { title, date: day, time: start, end: endTime(ttm(start), duration), saved: { time: start, duration } };
  },
  toParams({ title, date: day, time: start, end, saved: opened }) {
    const duration = formDuration({ time: start, end, saved: opened });
    requireForm('end', end, duration > 0, `a time after ${start}`);
    return { title, date: day, time: start, duration };
  },
});
