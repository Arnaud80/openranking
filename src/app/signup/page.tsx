import { SignupForm } from "@/components/signup-form";
import { getBaremeClassementFederal } from "@/lib/federal-ranking";

export default async function SignupPage() {
  const bareme = await getBaremeClassementFederal();
  return <SignupForm bareme={bareme} />;
}
