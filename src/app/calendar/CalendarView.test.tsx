import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CalendarView, { CalendarAppointment } from "./CalendarView";

function buildTodayAppointments(): CalendarAppointment[] {
  const now = new Date();
  const todayIso = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    10,
    0,
    0,
  ).toISOString();

  return [
    {
      id: "apt-scheduled",
      date: todayIso,
      price: 120,
      status: "SCHEDULED",
      clientId: "client-1",
      client: {
        id: "client-1",
        name: "Alice Johnson",
        phone: "0400000001",
        address: "10 King St",
        email: "alice@example.com",
      },
    },
    {
      id: "apt-completed",
      date: todayIso,
      price: 150,
      status: "COMPLETED",
      clientId: "client-2",
      client: {
        id: "client-2",
        name: "Bob Smith",
        phone: "0400000002",
        address: "20 Queen St",
        email: "bob@example.com",
      },
    },
    {
      id: "apt-cancelled",
      date: todayIso,
      price: 200,
      status: "CANCELLED",
      clientId: "client-3",
      client: {
        id: "client-3",
        name: "Charlie Cancelled",
        phone: "0400000003",
        address: "30 Prince St",
        email: "charlie@example.com",
      },
    },
  ];
}

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    writable: true,
    configurable: true,
    value: width,
  });
  fireEvent(window, new Event("resize"));
}

describe("CalendarView", () => {
  afterEach(() => {
    setViewportWidth(1024);
  });

  it("displays SCHEDULED and COMPLETED appointments and excludes CANCELLED appointments", () => {
    const appointments = buildTodayAppointments();

    render(<CalendarView appointments={appointments} />);

    // Both SCHEDULED and COMPLETED clients should appear in the week view
    expect(screen.getByText("Alice J.")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();

    expect(screen.getByText("Bob S.")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();

    // CANCELLED client should NOT appear
    expect(screen.queryByText("Charlie C.")).not.toBeInTheDocument();
    expect(screen.queryByText("Cancelled")).not.toBeInTheDocument();

    // Summary strip should count 2 cleanings (1 scheduled, 1 completed) and $270.00 AUD
    expect(screen.getByText("2 cleanings")).toBeInTheDocument();
    expect(screen.getByText("$270.00 AUD")).toBeInTheDocument();
    expect(screen.getByText("(1 scheduled, 1 completed)")).toBeInTheDocument();
  });

  it("shows week-style cards with client name on desktop in 2 Weeks view and compact time on mobile", () => {
    const appointments = buildTodayAppointments();

    setViewportWidth(1280);
    render(<CalendarView appointments={appointments} />);

    fireEvent.click(screen.getByRole("button", { name: "2 Weeks" }));

    // Desktop should display detailed week-like card with client name, time, and status
    expect(screen.getByText("Alice J.")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Bob S.")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("10:00")).toHaveLength(2);

    // Resize to mobile viewport: should fall back to compact time-only buttons
    setViewportWidth(375);

    expect(screen.queryByText("Alice J.")).not.toBeInTheDocument();
    expect(screen.queryByText("Bob S.")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduled")).not.toBeInTheDocument();
    expect(screen.getAllByText("10:00")).toHaveLength(2);
  });

  it("shows week-style cards with client name on desktop in Month view and compact time on mobile", () => {
    const appointments = buildTodayAppointments();

    setViewportWidth(1280);
    render(<CalendarView appointments={appointments} />);

    fireEvent.click(screen.getByRole("button", { name: "Month" }));

    // Desktop should display detailed week-like card with client name, time, and status
    expect(screen.getByText("Alice J.")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Bob S.")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("10:00")).toHaveLength(2);

    // Resize to mobile viewport: should fall back to compact time-only buttons
    setViewportWidth(375);

    expect(screen.queryByText("Alice J.")).not.toBeInTheDocument();
    expect(screen.queryByText("Bob S.")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduled")).not.toBeInTheDocument();
    expect(screen.getAllByText("10:00")).toHaveLength(2);
  });
});
