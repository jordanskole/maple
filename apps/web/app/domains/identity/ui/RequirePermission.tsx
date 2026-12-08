import { Text } from "@chakra-ui/react";
import { useSession } from "../hooks/useSession";

export default function RequirePermission({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) {
  const { can } = useSession();
  if (!can(permission)) {
    return (
      <Text p="6" color="fg.muted">
        You don't have access to this page.
      </Text>
    );
  }
  return <>{children}</>;
}
