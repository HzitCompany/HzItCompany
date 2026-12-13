import { createBrowserRouter } from "react-router";
import { Layout } from "./components/Layout";
import { RequireAuth } from "./auth/RequireAuth";
import { RequireAdmin } from "./auth/RequireAdmin";
import { AdminLogin } from "./pages/AdminLogin";
import { PortalLogin } from "./pages/PortalLogin";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Layout,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import("./pages/Home")).Home }),
      },
      {
        path: "about",
        lazy: async () => ({ Component: (await import("./pages/About")).About }),
      },
      {
        path: "services",
        lazy: async () => ({ Component: (await import("./pages/Services")).Services }),
      },
      {
        path: "portfolio",
        lazy: async () => ({ Component: (await import("./pages/Portfolio")).Portfolio }),
      },
      {
        path: "contact",
        lazy: async () => ({ Component: (await import("./pages/Contact")).Contact }),
      },
      {
        path: "hire-us",
        lazy: async () => {
          const { HireUs } = await import("./pages/HireUs");
          return { Component: () => <RequireAuth><HireUs /></RequireAuth> };
        },
      },
      {
        path: "careers",
        lazy: async () => ({ Component: (await import("./pages/Careers")).Careers }),
      },
      {
        path: "careers/apply/:formId",
        lazy: async () => {
          const { CareerApply } = await import("./pages/CareerApply");
          return { Component: () => <RequireAuth><CareerApply /></RequireAuth> };
        },
      },
      {
        path: "notifications",
        lazy: async () => ({ Component: (await import("./pages/Notifications")).Notifications }),
      },
      {
        path: "checkout",
        lazy: async () => ({ Component: (await import("./pages/Checkout")).Checkout }),
      },
      {
        path: "payment/success",
        lazy: async () => ({ Component: (await import("./pages/PaymentSuccess")).PaymentSuccess }),
      },
      {
        path: "portal/login",
        Component: PortalLogin,
      },
      {
        path: "auth",
        lazy: async () => ({ Component: (await import("./pages/Auth")).Auth }),
      },
      {
        path: "login",
        lazy: async () => ({ Component: (await import("./pages/Auth")).Auth }),
      },
      {
        path: "auth/callback",
        lazy: async () => ({ Component: (await import("./pages/AuthCallback")).AuthCallback }),
      },
      {
        path: "portal",
        lazy: async () => ({ Component: (await import("./pages/PortalDashboard")).PortalDashboard }),
      },
      {
        // Alias — some auth redirects land here after login
        path: "portal/dashboard",
        lazy: async () => ({ Component: (await import("./pages/PortalDashboard")).PortalDashboard }),
      },
      {
        path: "profile",
        lazy: async () => {
          const { Profile } = await import("./pages/Profile");
          return { Component: () => <RequireAuth><Profile /></RequireAuth> };
        },
      },
      {
        path: "submissions",
        lazy: async () => {
          const { Submissions } = await import("./pages/Submissions");
          return { Component: () => <RequireAuth><Submissions /></RequireAuth> };
        },
      },
      {
        path: "admin/login",
        Component: AdminLogin,
      },
      {
        path: "admin",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="summary" /></RequireAdmin> };
        },
      },
      {
        path: "admin/dashboard",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="summary" /></RequireAdmin> };
        },
      },
      {
        path: "admin/users",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="users" /></RequireAdmin> };
        },
      },
      {
        path: "admin/orders",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="orders" /></RequireAdmin> };
        },
      },
      {
        path: "admin/pricing",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="pricing" /></RequireAdmin> };
        },
      },
      {
        path: "admin/leads",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="submissions" /></RequireAdmin> };
        },
      },
      {
        path: "admin/submissions",
        lazy: async () => {
          const { AdminDashboard } = await import("./pages/AdminDashboard");
          return { Component: () => <RequireAdmin><AdminDashboard initialTab="submissions" /></RequireAdmin> };
        },
      },
      {
        path: "admin/careers",
        lazy: async () => {
          const { AdminCareers } = await import("./pages/AdminCareers");
          return { Component: () => <RequireAdmin><AdminCareers /></RequireAdmin> };
        },
      },
      {
        path: "admin/content",
        lazy: async () => {
          const { AdminContent } = await import("./pages/AdminContent");
          return { Component: () => <RequireAdmin><AdminContent /></RequireAdmin> };
        },
      },
    ],
  },
]);
