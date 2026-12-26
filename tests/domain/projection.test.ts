import { describe, expect, test } from 'bun:test';
import { projectRoutinesForRange, type ProjectableRoutine } from '#lib/domain/projection.js';
import { buildFilteredDayItems } from '#lib/components/calendar/calendar-layout.js';

describe('Calendar routine projection', () => {
	const today = '2026-11-25'; // Wednesday

	const routines: ProjectableRoutine[] = [
		{
			id: 'r-interval',
			name: 'Water Plants',
			sessionGroup: 'Home',
			estimatedMinutes: 5,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 3,
			targetDaysOfWeek: null,
			lastCompletedDate: '2026-11-21' // Overdue (due Nov 24)
		},
		{
			id: 'r-weekly',
			name: 'Weekly Retro',
			sessionGroup: 'Growth',
			estimatedMinutes: 15,
			recurrenceType: 'WEEKLY_DAYS',
			frequencyDays: null,
			targetDaysOfWeek: [5], // Friday
			lastCompletedDate: '2026-11-20'
		},
		{
			id: 'r-done',
			name: 'Morning Mobility',
			sessionGroup: 'Health',
			estimatedMinutes: 10,
			recurrenceType: 'DAYS_INTERVAL',
			frequencyDays: 2,
			targetDaysOfWeek: null,
			lastCompletedDate: today
		}
	];

	test('combines historical completions, today due/overdue, and future projections accurately', () => {
		const projected = projectRoutinesForRange({
			routines,
			completions: [
				{ routineId: 'r-done', completedDate: today, actualDurationSeconds: 580, onTime: true },
				{
					routineId: 'r-weekly',
					completedDate: '2026-11-20',
					actualDurationSeconds: 900,
					onTime: true
				}
			],
			rangeStart: '2026-11-16',
			rangeEnd: '2026-12-06',
			todayStr: today
		});

		// Past completion present
		expect(projected['2026-11-20']).toHaveLength(1);
		expect(projected['2026-11-20'][0].status).toBe('COMPLETED');

		// Today has COMPLETED r-done and OVERDUE r-interval (r-done not duplicated!)
		const todayEvents = projected[today] ?? [];
		expect(todayEvents.find((e) => e.routineId === 'r-done')?.status).toBe('COMPLETED');
		expect(todayEvents.find((e) => e.routineId === 'r-interval')?.status).toBe('OVERDUE');
		expect(todayEvents.filter((e) => e.routineId === 'r-done')).toHaveLength(1);

		// Overdue DAYS_INTERVAL projects from today + interval (25 + 3 = 28, then Dec 1, Dec 4)
		expect(projected['2026-11-28']?.some((e) => e.routineId === 'r-interval')).toBe(true);
		expect(projected['2026-12-01']?.some((e) => e.routineId === 'r-interval')).toBe(true);
		expect(projected['2026-12-04']?.some((e) => e.routineId === 'r-interval')).toBe(true);

		// WEEKLY_DAYS projects future Fridays (Nov 27, Dec 4)
		expect(projected['2026-11-27']?.some((e) => e.routineId === 'r-weekly')).toBe(true);
		expect(projected['2026-12-04']?.some((e) => e.routineId === 'r-weekly')).toBe(true);
	});

	test('projects a routine pulled into tomorrow onto tomorrow without duplicating the original cycle day', () => {
		const pulledRoutines: ProjectableRoutine[] = [
			{
				id: 'r-pulled-interval',
				name: 'Clean Mirror',
				sessionGroup: 'Bathroom',
				estimatedMinutes: 10,
				recurrenceType: 'DAYS_INTERVAL',
				frequencyDays: 4,
				targetDaysOfWeek: null,
				lastCompletedDate: '2026-11-24', // normally due Nov 28
				pulledToDate: '2026-11-26' // pulled into tomorrow (Nov 26)
			},
			{
				id: 'r-pulled-weekly',
				name: 'Weekly Retro',
				sessionGroup: 'Growth',
				estimatedMinutes: 15,
				recurrenceType: 'WEEKLY_DAYS',
				frequencyDays: null,
				targetDaysOfWeek: [5], // Friday Nov 27
				lastCompletedDate: '2026-11-20',
				pulledToDate: '2026-11-26' // pulled into tomorrow Thursday Nov 26
			}
		];

		const projected = projectRoutinesForRange({
			routines: pulledRoutines,
			completions: [],
			rangeStart: '2026-11-25',
			rangeEnd: '2026-12-04',
			todayStr: today
		});

		const tomorrowEvents = projected['2026-11-26'] ?? [];
		expect(tomorrowEvents.find((e) => e.routineId === 'r-pulled-interval')?.isPulledEarly).toBe(
			true
		);
		expect(tomorrowEvents.find((e) => e.routineId === 'r-pulled-weekly')?.isPulledEarly).toBe(true);
		// Original Nov 28 / Nov 27 occurrences are not duplicated
		expect(projected['2026-11-28']?.some((e) => e.routineId === 'r-pulled-interval')).toBeFalsy();
		expect(projected['2026-11-27']?.some((e) => e.routineId === 'r-pulled-weekly')).toBeFalsy();
		// Subsequent cycles continue normally (Nov 26 + 4 = Nov 30, next Friday Dec 4)
		expect(projected['2026-11-30']?.some((e) => e.routineId === 'r-pulled-interval')).toBe(true);
		expect(projected['2026-12-04']?.some((e) => e.routineId === 'r-pulled-weekly')).toBe(true);

		// Viewing a later window starting AFTER pulledToDate must keep the exact same cycle dates
		const laterWindow = projectRoutinesForRange({
			routines: pulledRoutines,
			completions: [],
			rangeStart: '2026-11-27',
			rangeEnd: '2026-12-04',
			todayStr: today
		});
		expect(laterWindow['2026-11-28']?.some((e) => e.routineId === 'r-pulled-interval')).toBeFalsy();
		expect(laterWindow['2026-11-27']?.some((e) => e.routineId === 'r-pulled-weekly')).toBeFalsy();
		expect(laterWindow['2026-11-30']?.some((e) => e.routineId === 'r-pulled-interval')).toBe(true);
		expect(laterWindow['2026-12-04']?.some((e) => e.routineId === 'r-pulled-weekly')).toBe(true);
	});

	test('buildFilteredDayItems emits unique uids when a routine has multiple COMPLETED events on the same date', () => {
		const projected = projectRoutinesForRange({
			routines: [
				{
					id: 'r-dup',
					name: 'Hydrate',
					sessionGroup: 'Health',
					estimatedMinutes: 5,
					recurrenceType: 'DAYS_INTERVAL',
					frequencyDays: 1,
					targetDaysOfWeek: null,
					lastCompletedDate: today
				}
			],
			completions: [
				{ routineId: 'r-dup', completedDate: today, actualDurationSeconds: 120, onTime: true },
				{ routineId: 'r-dup', completedDate: today, actualDurationSeconds: 180, onTime: true }
			],
			rangeStart: today,
			rangeEnd: today,
			todayStr: today
		});

		const { anytime, scheduled } = buildFilteredDayItems(
			{
				date: today,
				dayOfMonth: 25,
				isCurrentPeriod: true,
				isToday: true,
				trackedSeconds: 0,
				targetMinutes: 240,
				plannedTotalMinutes: 10,
				wakingCapacityMinutes: 960,
				utilizationPercent: 1,
				capacityStatus: 'BALANCED',
				workProgressPercent: 100,
				workTargets: [],
				plannedTodos: [],
				trackedSessions: [],
				routines: projected[today] ?? [],
				events: [],
				sleepMinutes: null
			},
			{
				searchQuery: '',
				selectedType: 'all',
				selectedCategoryId: 'all',
				showRoutines: true
			}
		);

		const uids = [...scheduled, ...anytime].map((item) => item.uid);
		expect(uids).toHaveLength(2);
		expect(new Set(uids).size).toBe(2);
	});

	test('projects MONTHLY_DATE routines across month boundaries with end-of-month clamping', () => {
		const projected = projectRoutinesForRange({
			routines: [
				{
					id: 'rt-monthly',
					name: 'Pay Rent',
					sessionGroup: 'Admin',
					estimatedMinutes: 10,
					recurrenceType: 'MONTHLY_DATE',
					frequencyDays: null,
					targetDaysOfWeek: null,
					targetDayOfMonth: 31,
					lastCompletedDate: '2026-01-31'
				}
			],
			completions: [],
			rangeStart: '2026-02-01',
			rangeEnd: '2026-04-30',
			todayStr: '2026-02-10'
		});

		expect(projected['2026-02-28']?.map((e) => e.routineId)).toEqual(['rt-monthly']);
		expect(projected['2026-03-31']?.map((e) => e.routineId)).toEqual(['rt-monthly']);
		expect(projected['2026-04-30']?.map((e) => e.routineId)).toEqual(['rt-monthly']);
	});
});
