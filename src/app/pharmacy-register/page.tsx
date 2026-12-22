import { redirect } from 'next/navigation'

// One pharmacy registration path only (audit Part 1 #4): the old
// /pharmacy-register form had weaker rules (6-char password, no licence
// expiry/document) than /partner-apply. Old shared links land on the
// single verified partner application instead.
export default function Page() {
  redirect('/partner-apply?role=PHARMACY')
}
