import { Navigate, useLocation } from "react-router-dom";

export default function Analytics() {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  search.set("section", "analytics");
  return <Navigate to={{ pathname: "/dashboard", search: `?${search.toString()}`, hash: location.hash }} replace />;
}
