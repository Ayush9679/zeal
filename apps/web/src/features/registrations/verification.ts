export interface StudentIdVerifier {
  verify(studentId: string): Promise<boolean>;
}

/** Fictional IDs for the frontend demo. Replace with a server endpoint backed by the private roster. */
export const mockStudentIdVerifier: StudentIdVerifier = {
  async verify(studentId) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return (
      (import.meta.env.DEV || import.meta.env.TEST) &&
      ['MGI-TEST-1001', 'MGI-TEST-1002'].includes(
        studentId.trim().toUpperCase(),
      )
    );
  },
};
