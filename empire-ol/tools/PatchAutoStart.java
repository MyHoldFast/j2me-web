import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.*;

import java.io.*;
import java.util.List;

/**
 * microemu Main.class 补丁：Common.initMIDlet(false) → initMIDlet(true)
 * 让模拟器加载 JAR 后自动启动 MIDlet，不再等人工点 Launch。
 *
 * 用法: java -cp .:asm3.jar:asm-tree-3.3.1.jar PatchAutoStart <in.class> <out.class>
 */
public class PatchAutoStart {
    public static void main(String[] args) throws Exception {
        byte[] in = readAll(args[0]);
        ClassNode cn = new ClassNode();
        new ClassReader(in).accept(cn, 0);

        int patched = 0;
        for (MethodNode m : (List<MethodNode>) cn.methods) {
            for (AbstractInsnNode n = m.instructions.getFirst(); n != null; n = n.getNext()) {
                // 找 invokevirtual Common.initMIDlet，前一条是 iconst_0 → 改 iconst_1
                if (n instanceof MethodInsnNode
                        && "initMIDlet".equals(((MethodInsnNode) n).name)
                        && n.getPrevious() != null
                        && n.getPrevious().getOpcode() == Opcodes.ICONST_0) {
                    m.instructions.set(n.getPrevious(), new InsnNode(Opcodes.ICONST_1));
                    patched++;
                }
            }
        }
        System.out.println("patched initMIDlet sites: " + patched);
        if (patched == 0) throw new RuntimeException("没找到 initMIDlet(false) 调用点");

        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        cn.accept(cw);
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write(cw.toByteArray());
        }
        System.out.println("written: " + args[1]);
    }

    static byte[] readAll(String path) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (FileInputStream in = new FileInputStream(path)) {
            byte[] tmp = new byte[8192];
            int n;
            while ((n = in.read(tmp)) > 0) buf.write(tmp, 0, n);
        }
        return buf.toByteArray();
    }
}
