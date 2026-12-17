import { LoginView, loginMetadata } from "@/lib/auth/login-view";

export const generateMetadata = loginMetadata;

export default function CentralLoginPage() {
  return <LoginView mode="signin" />;
}
