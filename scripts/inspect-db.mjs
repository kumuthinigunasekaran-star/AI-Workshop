// Read-only. Shows the value formats in `students` without printing names, emails or admission numbers.
import { MongoClient } from "mongodb";

const client = await new MongoClient(process.env.MONGODB_URI).connect();
const students = client.db("scholarscout").collection("students");
console.log("records:", await students.countDocuments());
const fields = ["course", "department", "year", "category", "state", "gender", "first_graduate",
  "govt_school", "disability", "orphan_or_lost_parent", "hostel", "cgpa", "class12_percentile", "family_income"];
for (const f of fields) {
  const values = await students.distinct(f);
  console.log(`${f}:`, values.map((v) => `${JSON.stringify(v)} (${typeof v})`).join(", "));
}
await client.close();
