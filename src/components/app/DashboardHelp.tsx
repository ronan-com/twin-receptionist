import { useRouterState } from "@tanstack/react-router";

const explanations = [
  { path: "/admin/receptionists", text: "A receptionist answers calls for one of your customers. Open it to change the greeting, choose a voice or make a test call. Add the customer's business details first." },
  { path: "/admin/clients", text: "A customer is a business paying you for a receptionist. Choose Add a customer, enter their business details, then follow the steps to set up their receptionist." },
  { path: "/admin/calls", text: "Calls shows conversations handled by your receptionists. Open a call to read what was said. Bookings shows the appointments they recorded. Use the date selector to change the period." },
  { path: "/admin/billing", text: "Choose a customer to manage their monthly payment link. You set the price and manage the customer relationship. Connected payment services handle the payment." },
  { path: "/admin/connections", text: "This is where your business connects to its telephone, calendar and other services. These accounts keep your receptionist running. Ask your setup provider if you need help connecting one." },
  { path: "/admin/phone-numbers", text: "A phone number lets people ring a receptionist. Open the receptionist's customer page to connect a number, then make a real call to check it answers correctly." },
];

export function DashboardHelp() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const explanation = explanations.find((item) => path === item.path || path.startsWith(item.path + "/"));
  if (!explanation) return null;
  return <details className="dashboard-help" key={path}>
    <summary>How does this work?</summary>
    <p>{explanation.text}</p>
  </details>;
}
